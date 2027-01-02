import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { loadReportConfigWithMeta } from "../config/index.ts";
import { LionReportError } from "../errors.ts";
import type { PluginAssetContribution } from "../plugins/types.ts";
import type { AssetManifest, Diagnostic, ResolvedAsset } from "../types.ts";
import { fetchAssetFromAddress } from "./address.ts";
import type { AssetFetchFn, FetchedAssetFiles } from "./address.ts";
import {
  computeAssetDirectoryHash,
  deriveAssetOwnershipState,
  loadProjectAssetLockfile,
} from "./lock-state.ts";
import type { AssetLockEntry } from "./lock-state.ts";
import { resolveTier2AssetDir, writeProjectAssetLockfile } from "./lock-writer.ts";
import { lookupAssetByRef, resolveAssetCatalog } from "./resolver.ts";
import { reviewStagedAssetDirectory } from "./review-gate.ts";

export interface AddAssetsOptions {
  readonly refs: readonly string[];
  readonly projectRoot: string;
  readonly configPath?: string | undefined;
  readonly ignoreEngines?: boolean | undefined;
  readonly force?: boolean | undefined;
  readonly fetcher?: AssetFetchFn | undefined;
  readonly env?: Readonly<Record<string, string | undefined>> | undefined;
  readonly pluginAssetPacks?: readonly PluginAssetContribution[] | undefined;
  readonly builtinAssetsDir?: string | undefined;
}

export interface InstalledAssetSummary {
  readonly id: string;
  readonly kind: AssetManifest["kind"];
  readonly version: string;
  readonly source: string;
  readonly integrity: string;
  readonly targetDir: string;
  readonly transitive: boolean;
}

export interface AddAssetsResult {
  readonly installed: readonly InstalledAssetSummary[];
  readonly lockPath: string;
  readonly warnings: readonly Diagnostic[];
}

export interface UpdateAssetsOptions {
  readonly assetIds?: readonly string[] | undefined;
  readonly all?: boolean | undefined;
  readonly projectRoot: string;
  readonly configPath?: string | undefined;
  readonly ignoreEngines?: boolean | undefined;
  readonly force?: boolean | undefined;
  readonly fetcher?: AssetFetchFn | undefined;
  readonly env?: Readonly<Record<string, string | undefined>> | undefined;
  readonly pluginAssetPacks?: readonly PluginAssetContribution[] | undefined;
  readonly builtinAssetsDir?: string | undefined;
}

export interface UpdateAssetsResult {
  readonly updated: readonly InstalledAssetSummary[];
  readonly lockPath: string;
  readonly warnings: readonly Diagnostic[];
}

export interface RemoveAssetOptions {
  readonly assetId: string;
  readonly projectRoot: string;
  readonly configPath?: string | undefined;
  readonly force?: boolean | undefined;
  readonly pluginAssetPacks?: readonly PluginAssetContribution[] | undefined;
  readonly builtinAssetsDir?: string | undefined;
}

export interface RemoveAssetResult {
  readonly id: string;
  readonly kind: AssetManifest["kind"];
  readonly removedDir: string;
  readonly lockPath?: string | undefined;
}

export interface EjectAssetOptions {
  readonly assetId: string;
  readonly projectRoot: string;
  readonly configPath?: string | undefined;
  readonly ignoreEngines?: boolean | undefined;
  readonly pluginAssetPacks?: readonly PluginAssetContribution[] | undefined;
  readonly builtinAssetsDir?: string | undefined;
}

export interface EjectAssetResult {
  readonly id: string;
  readonly kind: AssetManifest["kind"];
  readonly previousState: "builtin" | "synced" | "customized" | "local";
  readonly targetDir: string;
  readonly lockPath?: string | undefined;
}

interface StagedAssetItem {
  readonly manifest: AssetManifest;
  readonly fetched: FetchedAssetFiles;
  readonly stagedDir: string;
  readonly integrity: string;
  readonly fileDigests: Readonly<Record<string, string>>;
  readonly transitive: boolean;
}

async function writeFilesToDir(
  dirPath: string,
  files: ReadonlyMap<string, Uint8Array>,
): Promise<void> {
  await mkdir(dirPath, { recursive: true });
  for (const [filename, bytes] of files) {
    if (
      filename.includes("/") ||
      filename.includes("\\") ||
      filename === "." ||
      filename === ".."
    ) {
      throw new LionReportError({
        code: "disallowed-asset-file",
        exitCode: 1,
        message: `Disallowed path-like filename "${filename}" in fetched asset.`,
      });
    }
    await writeFile(join(dirPath, filename), bytes);
  }
}

async function pruneEmptyParentDir(dirPath: string): Promise<void> {
  try {
    const remaining = await readdir(dirPath);
    if (remaining.length === 0) {
      await rm(dirPath, { recursive: true, force: true });
    }
  } catch {
    // Ignore missing or non-empty parent
  }
}

function findAssetInCatalogById(
  catalog: Awaited<ReturnType<typeof resolveAssetCatalog>>,
  assetId: string,
): ResolvedAsset | undefined {
  const trimmed = assetId.trim();
  const direct =
    catalog.themes.get(trimmed) ??
    catalog.templates.get(trimmed) ??
    catalog.componentsById.get(trimmed);
  if (direct !== undefined) return direct;

  // Allow bare short name lookup if unambiguous
  if (!trimmed.startsWith("@")) {
    const byTheme = lookupAssetByRef(catalog.themes, trimmed, "theme");
    const byTemplate = lookupAssetByRef(catalog.templates, trimmed, "template");
    const compMatches = [...catalog.componentsById.values()].filter(
      (c) => c.shortName === trimmed || c.manifest.tagName === trimmed,
    );
    const hits = [
      ...(byTheme ? [byTheme] : []),
      ...(byTemplate ? [byTemplate] : []),
      ...compMatches,
    ];
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) {
      throw new LionReportError({
        code: "ambiguous-asset-name",
        exitCode: 2,
        message: `Ambiguous asset reference "${trimmed}" matches multiple assets: ${hits.map((h) => h.id).join(", ")}.`,
        hint: "Pass the full scoped ID (@scope/name).",
      });
    }
  }

  return undefined;
}

/**
 * Verifies that overlaying all staged assets onto the current `.lion-report/` workspace
 * passes full 4-tier `resolveAssetCatalog()` validation (catching `<TagName>` collisions and
 * missing `"override": true` over protected built-ins) BEFORE any project files are mutated.
 */
async function runOverlayCatalogPreflight(options: {
  readonly stagingRoot: string;
  readonly projectLionDir: string;
  readonly stagedItems: readonly StagedAssetItem[];
  readonly ignoreEngines?: boolean | undefined;
  readonly pluginAssetPacks?: readonly PluginAssetContribution[] | undefined;
  readonly builtinAssetsDir?: string | undefined;
}): Promise<void> {
  const overlayProjectRoot = join(options.stagingRoot, "overlay-project");
  const overlayLionDir = join(overlayProjectRoot, ".lion-report");
  await mkdir(overlayLionDir, { recursive: true });

  for (const sub of ["themes", "templates", "components"]) {
    const srcSub = join(options.projectLionDir, sub);
    if (existsSync(srcSub)) {
      await cp(srcSub, join(overlayLionDir, sub), { recursive: true });
    }
  }

  for (const item of options.stagedItems) {
    const dest = resolveTier2AssetDir(overlayLionDir, item.manifest.kind, item.manifest.id);
    await rm(dest, { recursive: true, force: true });
    await cp(item.stagedDir, dest, { recursive: true });
  }

  await resolveAssetCatalog({
    projectRoot: overlayProjectRoot,
    pluginAssetPacks: options.pluginAssetPacks,
    builtinAssetsDir: options.builtinAssetsDir,
    ignoreEngines: options.ignoreEngines,
  });
}

/**
 * Stages, recursively resolves transitive template dependencies (`requires.components` and
 * `defaultTheme`), runs every static security & catalog-overlay gate in `os.tmpdir()`, and
 * atomically commits all assets + timestamp-free `.lion-report/lock.json` (`D-05` Verdict 5).
 *
 * On ANY failure, zero files are written to `.lion-report/` and the staging directory is purged.
 */
export async function addProjectAssets(options: AddAssetsOptions): Promise<AddAssetsResult> {
  if (options.refs.length === 0) {
    throw new LionReportError({
      code: "invalid-asset-address",
      exitCode: 2,
      message: "Specify at least one asset reference to add.",
    });
  }

  const { config, resolvedProjectRoot } = await loadReportConfigWithMeta({
    explicitConfigPath: options.configPath,
    projectRoot: resolve(options.projectRoot),
    ignoreEngines: options.ignoreEngines,
  });

  const projectLionDir = join(resolvedProjectRoot, ".lion-report");
  const existingLock = loadProjectAssetLockfile(projectLionDir);
  const currentCatalog = await resolveAssetCatalog({
    projectRoot: resolvedProjectRoot,
    pluginAssetPacks: options.pluginAssetPacks,
    builtinAssetsDir: options.builtinAssetsDir,
    ignoreEngines: options.ignoreEngines,
  });

  const stagingRoot = join(
    tmpdir(),
    `lion-report-add-${String(process.pid)}-${randomBytes(6).toString("hex")}`,
  );
  await mkdir(stagingRoot, { recursive: true });

  try {
    const stagedById = new Map<string, StagedAssetItem>();
    const allWarnings: Diagnostic[] = [];
    const queue: Array<{
      readonly ref: string;
      readonly fetched?: FetchedAssetFiles | undefined;
      readonly transitive: boolean;
    }> = options.refs.map((ref) => ({ ref, transitive: false }));

    let stageCounter = 0;

    while (queue.length > 0) {
      const next = queue.shift();
      if (next === undefined) continue;

      const fetched =
        next.fetched ??
        (await fetchAssetFromAddress({
          ref: next.ref,
          cwd: resolvedProjectRoot,
          registries: config.registries,
          fetcher: options.fetcher,
          env: options.env,
        }));

      const itemStageDir = join(stagingRoot, `item-${String(stageCounter)}`);
      stageCounter += 1;
      await writeFilesToDir(itemStageDir, fetched.files);

      const reviewed = await reviewStagedAssetDirectory({
        dirPath: itemStageDir,
        ignoreEngines: options.ignoreEngines,
      });

      const assetId = reviewed.manifest.id;
      if (stagedById.has(assetId)) {
        continue;
      }

      // Guard against silently clobbering a locally customized locked asset unless `--force`
      const targetDir = resolveTier2AssetDir(projectLionDir, reviewed.manifest.kind, assetId);
      if (!options.force && existsSync(targetDir)) {
        const ownership = deriveAssetOwnershipState({
          assetId,
          dirPath: targetDir,
          isBuiltin: false,
          lockfile: existingLock,
        });
        if (ownership.state === "customized") {
          throw new LionReportError({
            code: "asset-customized-conflict",
            exitCode: 1,
            message: `Asset "${assetId}" has local modifications ("customized") at ${targetDir}.`,
            hint: "Pass --force to overwrite local changes, or run `lion-report assets eject` to keep it as a local asset.",
          });
        }
      }

      const { integrity, files: fileDigests } = computeAssetDirectoryHash(itemStageDir);
      allWarnings.push(...reviewed.warnings);
      stagedById.set(assetId, {
        manifest: reviewed.manifest,
        fetched,
        stagedDir: itemStageDir,
        integrity,
        fileDigests,
        transitive: next.transitive,
      });

      // Transitive resolution for templates: `requires.components` and optional `defaultTheme`
      if (reviewed.manifest.kind === "template") {
        const requiredComponents = reviewed.manifest.requires?.components ?? [];
        for (const depId of requiredComponents) {
          if (stagedById.has(depId) || currentCatalog.componentsById.has(depId)) {
            continue;
          }
          const depFromSameReg = fetched.registryContext?.index.items.find((i) => i.id === depId);
          if (depFromSameReg !== undefined && fetched.registryContext !== undefined) {
            const depFetched = await fetched.registryContext.fetchItem(depFromSameReg);
            queue.push({ ref: depId, fetched: depFetched, transitive: true });
          } else {
            queue.push({ ref: depId, transitive: true });
          }
        }

        const defaultTheme = reviewed.manifest.defaultTheme;
        if (defaultTheme !== undefined) {
          const alreadyTheme =
            stagedById.has(defaultTheme) ||
            lookupAssetByRef(currentCatalog.themes, defaultTheme, "theme") !== undefined;
          if (!alreadyTheme) {
            const themeFromSameReg = fetched.registryContext?.index.items.find(
              (i) =>
                i.kind === "theme" && (i.id === defaultTheme || i.id.endsWith(`/${defaultTheme}`)),
            );
            if (themeFromSameReg !== undefined && fetched.registryContext !== undefined) {
              const themeFetched = await fetched.registryContext.fetchItem(themeFromSameReg);
              queue.push({ ref: themeFromSameReg.id, fetched: themeFetched, transitive: true });
            } else if (defaultTheme.startsWith("@")) {
              queue.push({ ref: defaultTheme, transitive: true });
            }
          }
        }
      }
    }

    const stagedList = [...stagedById.values()];

    // Whole-catalog overlay preflight before touching `.lion-report/`
    await runOverlayCatalogPreflight({
      stagingRoot,
      projectLionDir,
      stagedItems: stagedList,
      ignoreEngines: options.ignoreEngines,
      pluginAssetPacks: options.pluginAssetPacks,
      builtinAssetsDir: options.builtinAssetsDir,
    });

    // Atomic commit phase: all validations succeeded
    const nextLockAssets: Record<string, AssetLockEntry> = {
      ...(existingLock?.assets ?? {}),
    };
    const installed: InstalledAssetSummary[] = [];

    for (const item of stagedList) {
      const targetDir = resolveTier2AssetDir(projectLionDir, item.manifest.kind, item.manifest.id);
      await rm(targetDir, { recursive: true, force: true });
      await mkdir(dirname(targetDir), { recursive: true });
      await cp(item.stagedDir, targetDir, { recursive: true });

      nextLockAssets[item.manifest.id] = {
        kind: item.manifest.kind,
        version: item.manifest.version,
        source: item.fetched.source,
        ...(item.fetched.resolvedRef !== undefined
          ? { resolvedRef: item.fetched.resolvedRef }
          : {}),
        integrity: item.integrity,
        files: item.fileDigests,
      };

      installed.push({
        id: item.manifest.id,
        kind: item.manifest.kind,
        version: item.manifest.version,
        source: item.fetched.source,
        integrity: item.integrity,
        targetDir,
        transitive: item.transitive,
      });
    }

    const lockPath = await writeProjectAssetLockfile(projectLionDir, {
      schemaVersion: "0.1",
      assets: nextLockAssets,
    });

    return {
      installed,
      lockPath,
      warnings: allWarnings,
    };
  } finally {
    await rm(stagingRoot, { recursive: true, force: true });
  }
}

/**
 * Updates one or more locked assets from their recorded `lock.json#source`, refusing to
 * overwrite `"customized"` assets (`asset-customized-conflict`, exit `1`) unless `force: true`.
 */
export async function updateProjectAssets(
  options: UpdateAssetsOptions,
): Promise<UpdateAssetsResult> {
  const { resolvedProjectRoot } = await loadReportConfigWithMeta({
    explicitConfigPath: options.configPath,
    projectRoot: resolve(options.projectRoot),
    ignoreEngines: options.ignoreEngines,
  });

  const projectLionDir = join(resolvedProjectRoot, ".lion-report");
  const lockfile = loadProjectAssetLockfile(projectLionDir);
  if (lockfile === undefined || Object.keys(lockfile.assets).length === 0) {
    throw new LionReportError({
      code: "asset-not-found",
      exitCode: 2,
      message: "No locked assets found in .lion-report/lock.json to update.",
      hint: "Install an asset first with `lion-report add <ref>`.",
    });
  }

  const targetIds =
    options.all === true || (options.assetIds?.length ?? 0) === 0
      ? Object.keys(lockfile.assets).sort()
      : [...(options.assetIds ?? [])];

  const refsToFetch: string[] = [];
  for (const id of targetIds) {
    const entry = lockfile.assets[id];
    if (entry === undefined) {
      throw new LionReportError({
        code: "asset-not-found",
        exitCode: 2,
        message: `Asset "${id}" is not tracked in .lion-report/lock.json.`,
        hint: "Only assets installed via `lion-report add` can be updated.",
      });
    }
    const targetDir = resolveTier2AssetDir(projectLionDir, entry.kind, id);
    if (!options.force && existsSync(targetDir)) {
      const ownership = deriveAssetOwnershipState({
        assetId: id,
        dirPath: targetDir,
        isBuiltin: false,
        lockfile,
      });
      if (ownership.state === "customized") {
        throw new LionReportError({
          code: "asset-customized-conflict",
          exitCode: 1,
          message: `Refusing to update customized asset "${id}" at ${targetDir}.`,
          hint: "Pass --force to overwrite local modifications, or run `lion-report assets eject` to detach it from lock.json.",
        });
      }
    }
    refsToFetch.push(entry.source);
  }

  const added = await addProjectAssets({
    refs: refsToFetch,
    projectRoot: resolvedProjectRoot,
    configPath: options.configPath,
    ignoreEngines: options.ignoreEngines,
    force: options.force,
    fetcher: options.fetcher,
    env: options.env,
    pluginAssetPacks: options.pluginAssetPacks,
    builtinAssetsDir: options.builtinAssetsDir,
  });

  return {
    updated: added.installed,
    lockPath: added.lockPath,
    warnings: added.warnings,
  };
}

/**
 * Removes an installed Tier-2 project asset from `.lion-report/` and `.lion-report/lock.json`,
 * refusing if another installed template declares it in `requires.components` unless `force: true`.
 */
export async function removeProjectAsset(options: RemoveAssetOptions): Promise<RemoveAssetResult> {
  const { resolvedProjectRoot } = await loadReportConfigWithMeta({
    explicitConfigPath: options.configPath,
    projectRoot: resolve(options.projectRoot),
  });

  const projectLionDir = join(resolvedProjectRoot, ".lion-report");
  const catalog = await resolveAssetCatalog({
    projectRoot: resolvedProjectRoot,
    pluginAssetPacks: options.pluginAssetPacks,
    builtinAssetsDir: options.builtinAssetsDir,
  });

  const asset = findAssetInCatalogById(catalog, options.assetId);
  if (asset === undefined || asset.tier !== 2) {
    throw new LionReportError({
      code: "asset-not-found",
      exitCode: 2,
      message: `No project-installed asset "${options.assetId}" found under .lion-report/.`,
      hint: "Run `lion-report assets` to inspect installed Tier-2 asset IDs.",
    });
  }

  if (!options.force && asset.manifest.kind === "component") {
    const dependents: string[] = [];
    for (const tpl of catalog.templates.values()) {
      if (tpl.tier !== 2) continue;
      if (tpl.manifest.requires?.components?.includes(asset.id)) {
        dependents.push(tpl.id);
      }
    }
    if (dependents.length > 0) {
      throw new LionReportError({
        code: "asset-in-use",
        exitCode: 1,
        message: `Cannot remove component "${asset.id}" because installed template(s) require it: ${dependents.join(", ")}.`,
        hint: "Remove the dependent template(s) first or pass --force.",
      });
    }
  }

  await rm(asset.dirPath, { recursive: true, force: true });
  await pruneEmptyParentDir(dirname(asset.dirPath));

  const lockfile = loadProjectAssetLockfile(projectLionDir);
  let lockPath: string | undefined;
  if (lockfile !== undefined && asset.id in lockfile.assets) {
    const nextAssets: Record<string, AssetLockEntry> = { ...lockfile.assets };
    delete nextAssets[asset.id];
    lockPath = await writeProjectAssetLockfile(projectLionDir, {
      schemaVersion: "0.1",
      assets: nextAssets,
    });
  }

  return {
    id: asset.id,
    kind: asset.manifest.kind,
    removedDir: asset.dirPath,
    lockPath,
  };
}

/**
 * Ejects an asset into first-class local ownership (`"local"` state):
 * - For a `"builtin"` Tier-4 asset: copies its pure-data files into `.lion-report/` with
 *   `derivedFrom` recorded in `manifest.json` (and `"override": true` for components), without
 *   creating a `lock.json` entry.
 * - For a `"synced"` or `"customized"` Tier-2 asset: detaches its entry from `.lion-report/lock.json`
 *   so it becomes `"local"` (protected from `update` and dropping the `+local` provenance suffix).
 */
export async function ejectProjectAsset(options: EjectAssetOptions): Promise<EjectAssetResult> {
  const { resolvedProjectRoot } = await loadReportConfigWithMeta({
    explicitConfigPath: options.configPath,
    projectRoot: resolve(options.projectRoot),
    ignoreEngines: options.ignoreEngines,
  });

  const projectLionDir = join(resolvedProjectRoot, ".lion-report");
  const catalog = await resolveAssetCatalog({
    projectRoot: resolvedProjectRoot,
    pluginAssetPacks: options.pluginAssetPacks,
    builtinAssetsDir: options.builtinAssetsDir,
    ignoreEngines: options.ignoreEngines,
  });

  const asset = findAssetInCatalogById(catalog, options.assetId);
  if (asset === undefined) {
    throw new LionReportError({
      code: "asset-not-found",
      exitCode: 2,
      message: `Asset "${options.assetId}" not found in resolved catalog.`,
      hint: "Run `lion-report assets` to list available themes, templates, and components.",
    });
  }

  if (asset.tier === 4 || asset.ownershipState === "builtin") {
    const targetDir = resolveTier2AssetDir(projectLionDir, asset.manifest.kind, asset.id);
    if (existsSync(targetDir)) {
      throw new LionReportError({
        code: "asset-already-exists",
        exitCode: 1,
        message: `Local asset directory already exists at ${targetDir}.`,
        hint: "Edit the existing local copy directly or remove it before ejecting again.",
      });
    }

    await mkdir(dirname(targetDir), { recursive: true });
    await cp(asset.dirPath, targetDir, { recursive: true });

    const manifestPath = join(targetDir, "manifest.json");
    const rawManifest = JSON.parse(await readFile(manifestPath, "utf8")) as Record<string, unknown>;
    const updatedManifest: Record<string, unknown> = {
      ...rawManifest,
      derivedFrom: {
        id: asset.id,
        version: asset.manifest.version,
        source: "builtin",
      },
      ...(asset.manifest.kind === "component" ? { override: true } : {}),
    };
    await writeFile(manifestPath, `${JSON.stringify(updatedManifest, null, 2)}\n`, "utf8");

    return {
      id: asset.id,
      kind: asset.manifest.kind,
      previousState: "builtin",
      targetDir,
    };
  }

  const lockfile = loadProjectAssetLockfile(projectLionDir);
  let lockPath: string | undefined;
  if (lockfile !== undefined && asset.id in lockfile.assets) {
    const nextAssets: Record<string, AssetLockEntry> = { ...lockfile.assets };
    delete nextAssets[asset.id];
    lockPath = await writeProjectAssetLockfile(projectLionDir, {
      schemaVersion: "0.1",
      assets: nextAssets,
    });
  }

  return {
    id: asset.id,
    kind: asset.manifest.kind,
    previousState: asset.ownershipState,
    targetDir: asset.dirPath,
    lockPath,
  };
}
