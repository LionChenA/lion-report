import type { Dirent } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { LionReportError } from "../errors.ts";
import type { PluginAssetContribution } from "../plugins/types.ts";
import type {
  AssetTier,
  ComponentManifest,
  Diagnostic,
  ResolvedAsset,
  TemplateManifest,
  ThemeManifest,
} from "../types.ts";
import { isIgnoredOsMetadataFile, verifyAssetDirectoryAllowlist } from "./allowlist.ts";
import type { PureDataAssetKind } from "./allowlist.ts";
import {
  computeAssetDirectoryHash,
  deriveAssetOwnershipState,
  loadProjectAssetLockfile,
} from "./lock-state.ts";
import type { AssetLockfile } from "./lock-state.ts";
import { extractAssetShortName, parseAssetManifest } from "./manifest.ts";
import { CURRENT_LION_REPORT_VERSION, verifyEngineCompatibility } from "./semver.ts";

const DEFAULT_BUILTIN_ASSETS_DIR = fileURLToPath(new URL("../../../assets", import.meta.url));

const PROTECTED_BUILTIN_COMPONENT_TAGS: ReadonlySet<string> = new Set([
  "Callout",
  "KpiGrid",
  "Compare",
  "Timeline",
  "Decision",
  "Figure",
  "Badge",
]);

export interface AssetResolverOptions {
  readonly cliThemePath?: string | undefined;
  readonly cliTemplatePath?: string | undefined;
  readonly cliComponentPath?: string | undefined;
  readonly projectRoot?: string | undefined;
  readonly pluginAssetsDir?: string | undefined;
  readonly pluginAssetPacks?: readonly PluginAssetContribution[] | undefined;
  readonly pluginAssets?: readonly ResolvedAsset[] | undefined;
  readonly builtinAssetsDir?: string | undefined;
  /** When true (and `builtinAssetsDir` is unset), Tier 4 loads solely from `tier: 4` `pluginAssetPacks`. */
  readonly disableDefaultBuiltinScan?: boolean | undefined;
  readonly protectedComponentNames?: ReadonlySet<string> | undefined;
  readonly ignoreEngines?: boolean | undefined;
}

export interface ResolvedAssetCatalog {
  /** Themes keyed by full scoped `id` (`@scope/slug`, plus `@cli/design-md` when `--theme` is a file). */
  readonly themes: ReadonlyMap<string, ResolvedAsset<ThemeManifest>>;
  /** Templates keyed by full scoped `id` (`@scope/slug`). */
  readonly templates: ReadonlyMap<string, ResolvedAsset<TemplateManifest>>;
  /** Components keyed by MDX `tagName` (PascalCase, e.g. `"Callout"`). */
  readonly components: ReadonlyMap<string, ResolvedAsset<ComponentManifest>>;
  /** Components keyed by full scoped `id` (`@scope/slug`, e.g. `"@lion-report/callout"`). */
  readonly componentsById: ReadonlyMap<string, ResolvedAsset<ComponentManifest>>;
  /** Non-blocking warnings collected during resolution (e.g. `--ignore-engines`). */
  readonly warnings: readonly Diagnostic[];
}

function errnoCode(error: unknown): string | undefined {
  if (!(error instanceof Error) || !("code" in error)) return undefined;
  const code: unknown = error.code;
  return typeof code === "string" ? code : undefined;
}

function manifestInvalid(message: string, file?: string): LionReportError {
  return new LionReportError({
    code: "asset-manifest-invalid",
    exitCode: 1,
    message,
    diagnostics: [{ severity: "error", code: "asset-manifest-invalid", message, file }],
  });
}

async function readdirSafe(dir: string): Promise<Dirent[] | undefined> {
  try {
    return await readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (errnoCode(error) === "ENOENT") return undefined;
    throw error;
  }
}

async function loadValidatedAssetDirectory(options: {
  readonly dirPath: string;
  readonly expectedKind?: PureDataAssetKind | undefined;
  readonly tier: AssetTier;
  readonly required: boolean;
  readonly lockfile?: AssetLockfile | undefined;
  readonly ignoreEngines?: boolean | undefined;
  readonly warnings: Diagnostic[];
}): Promise<ResolvedAsset | undefined> {
  const manifestPath = join(options.dirPath, "manifest.json");
  let text: string;
  try {
    text = await readFile(manifestPath, "utf8");
  } catch (error) {
    if (errnoCode(error) === "ENOENT") {
      if (options.required) {
        throw manifestInvalid(
          `No manifest.json in explicit asset directory: ${options.dirPath}`,
          manifestPath,
        );
      }
      return undefined;
    }
    throw manifestInvalid(
      `Cannot read ${manifestPath}: ${error instanceof Error ? error.message : String(error)}`,
      manifestPath,
    );
  }

  const manifest = parseAssetManifest(text, manifestPath);
  if (options.expectedKind !== undefined && manifest.kind !== options.expectedKind) {
    throw manifestInvalid(
      `Asset at ${options.dirPath} declared kind "${manifest.kind}", expected "${options.expectedKind}".`,
      manifestPath,
    );
  }

  const files = verifyAssetDirectoryAllowlist(options.dirPath, manifest.kind);
  options.warnings.push(
    ...verifyEngineCompatibility({
      label: `Asset ${manifest.id}`,
      engines: manifest.engines,
      file: manifestPath,
      ignoreEngines: options.ignoreEngines,
    }),
  );

  const ownership = deriveAssetOwnershipState({
    assetId: manifest.id,
    dirPath: options.dirPath,
    isBuiltin: options.tier === 4,
    lockfile: options.tier === 2 ? options.lockfile : undefined,
  });

  return {
    manifest,
    id: manifest.id,
    shortName: extractAssetShortName(manifest.id),
    tier: options.tier,
    dirPath: options.dirPath,
    files,
    ownershipState: ownership.state,
    integrity: ownership.integrity,
  };
}

/**
 * Scans an asset kind directory (`themes/`, `templates/`, or `components/`), supporting BOTH:
 * - 1-level asset directories (`<Name>/manifest.json`)
 * - 2-level scoped directories (`@scope/<name>/manifest.json` created by `lion-report add`)
 * Ignores harmless OS metadata files (`.DS_Store`, `Thumbs.db`).
 */
async function scanAssetKindContainer(options: {
  readonly containerDir: string | undefined;
  readonly expectedKind: PureDataAssetKind;
  readonly tier: AssetTier;
  readonly lockfile?: AssetLockfile | undefined;
  readonly ignoreEngines?: boolean | undefined;
  readonly warnings: Diagnostic[];
}): Promise<ResolvedAsset[]> {
  if (options.containerDir === undefined) return [];
  const entries = await readdirSafe(options.containerDir);
  if (entries === undefined) return [];

  const candidateDirs: string[] = [];
  for (const entry of entries) {
    if (isIgnoredOsMetadataFile(entry.name) || entry.name.startsWith(".")) {
      continue;
    }
    if (!entry.isDirectory()) {
      continue;
    }
    const firstLevelPath = join(options.containerDir, entry.name);
    if (entry.name.startsWith("@")) {
      const scopedChildren = (await readdirSafe(firstLevelPath)) ?? [];
      for (const child of scopedChildren) {
        if (isIgnoredOsMetadataFile(child.name) || child.name.startsWith(".")) {
          continue;
        }
        if (child.isDirectory()) {
          candidateDirs.push(join(firstLevelPath, child.name));
        }
      }
    } else {
      candidateDirs.push(firstLevelPath);
    }
  }

  const found: ResolvedAsset[] = [];
  for (const dirPath of candidateDirs.sort()) {
    const loaded = await loadValidatedAssetDirectory({
      dirPath,
      expectedKind: options.expectedKind,
      tier: options.tier,
      required: true,
      lockfile: options.lockfile,
      ignoreEngines: options.ignoreEngines,
      warnings: options.warnings,
    });
    if (loaded !== undefined) {
      found.push(loaded);
    }
  }

  return found.sort((a, b) => a.id.localeCompare(b.id));
}

function registerNonComponent<T extends ThemeManifest | TemplateManifest>(
  map: Map<string, ResolvedAsset<T>>,
  asset: ResolvedAsset<T>,
): void {
  const existing = map.get(asset.id);
  if (existing !== undefined && existing.tier === asset.tier) {
    const message = `Duplicate ${asset.manifest.kind} id "${asset.id}" within tier ${String(asset.tier)}: ${existing.dirPath} vs ${asset.dirPath}`;
    throw new LionReportError({
      code: "duplicate-asset",
      exitCode: 1,
      message,
      diagnostics: [{ severity: "error", code: "duplicate-asset", message }],
    });
  }
  map.set(asset.id, asset);
}

function registerComponent(
  byTag: Map<string, ResolvedAsset<ComponentManifest>>,
  byId: Map<string, ResolvedAsset<ComponentManifest>>,
  asset: ResolvedAsset<ComponentManifest>,
  protectedTags: ReadonlySet<string>,
): void {
  const tagName = asset.manifest.tagName;
  const existingById = byId.get(asset.id);
  if (existingById !== undefined && existingById.tier === asset.tier) {
    const message = `Duplicate component id "${asset.id}" within tier ${String(asset.tier)}: ${existingById.dirPath} vs ${asset.dirPath}`;
    throw new LionReportError({
      code: "duplicate-primitive",
      exitCode: 1,
      message,
      diagnostics: [{ severity: "error", code: "duplicate-primitive", message }],
    });
  }

  const existingByTag = byTag.get(tagName);
  if (existingByTag !== undefined && existingByTag.tier === asset.tier) {
    const message = `Duplicate component tagName "<${tagName}>" within tier ${String(asset.tier)}: ${existingByTag.id} (${existingByTag.dirPath}) vs ${asset.id} (${asset.dirPath})`;
    throw new LionReportError({
      code: "duplicate-primitive",
      exitCode: 1,
      message,
      diagnostics: [{ severity: "error", code: "duplicate-primitive", message }],
    });
  }

  const overridesBuiltin = asset.tier < 4 && protectedTags.has(tagName);
  if ((existingByTag !== undefined || overridesBuiltin) && asset.manifest.override !== true) {
    const targetTier = existingByTag !== undefined ? existingByTag.tier : 4;
    const message = `Component "${asset.id}" (<${tagName}>) at tier ${String(asset.tier)} overrides tier-${String(targetTier)} primitive without "override": true`;
    throw new LionReportError({
      code: "component-override-forbidden",
      exitCode: 1,
      message,
      diagnostics: [{ severity: "error", code: "component-override-forbidden", message }],
    });
  }

  byTag.set(tagName, asset);
  byId.set(asset.id, asset);
}

async function resolveCliTheme(
  targetPath: string,
  ignoreEngines: boolean | undefined,
  warnings: Diagnostic[],
): Promise<ResolvedAsset> {
  let info;
  try {
    info = await stat(targetPath);
  } catch {
    throw new LionReportError({
      code: "asset-not-found",
      exitCode: 2,
      message: `Explicit CLI theme path not found: ${targetPath}`,
      diagnostics: [
        {
          severity: "error",
          code: "asset-not-found",
          message: `Explicit CLI theme path not found: ${targetPath}`,
          file: targetPath,
        },
      ],
    });
  }

  if (info.isFile()) {
    const rawBytes = await readFile(targetPath);
    const { integrity } = computeAssetDirectoryHash(dirname(targetPath));
    const entry = basename(targetPath);
    const manifest: ThemeManifest = {
      schemaVersion: "0.1",
      id: "@cli/design-md",
      kind: "theme",
      version: "0.0.0",
      description: `Direct CLI DESIGN.md theme (${entry}, ${String(rawBytes.byteLength)} B)`,
      license: "UNLICENSED",
      author: "cli",
      engines: {
        lionReport: `>=${CURRENT_LION_REPORT_VERSION}`,
        tokenContract: "0.1",
      },
    };
    return {
      manifest,
      id: manifest.id,
      shortName: "design-md",
      tier: 1,
      dirPath: dirname(targetPath),
      files: [entry],
      ownershipState: "local",
      integrity,
      directDesignMdPath: targetPath,
    };
  }

  const loaded = await loadValidatedAssetDirectory({
    dirPath: targetPath,
    expectedKind: "theme",
    tier: 1,
    required: true,
    ignoreEngines,
    warnings,
  });
  if (loaded === undefined) {
    throw manifestInvalid(`No manifest.json in explicit CLI theme directory: ${targetPath}`);
  }
  return loaded;
}

/**
 * Hermetic 4-tier `AssetResolver` (`D-05` Verdict 5 / Ticket 10 Seam 3):
 * `1: CLI explicit path` > `2: project .lion-report/` > `3: Cordis plugin assets` > `4: built-in assets/`.
 * Never reads `~/.config/lion-report/`.
 */
export async function resolveAssetCatalog(
  options: AssetResolverOptions = {},
): Promise<ResolvedAssetCatalog> {
  const projectRoot = options.projectRoot ?? process.cwd();
  const builtinRoot = options.builtinAssetsDir ?? DEFAULT_BUILTIN_ASSETS_DIR;
  const protectedComponents = options.protectedComponentNames ?? PROTECTED_BUILTIN_COMPONENT_TAGS;
  const projectLionDir = join(projectRoot, ".lion-report");
  const lockfile = loadProjectAssetLockfile(projectLionDir);

  const themes = new Map<string, ResolvedAsset<ThemeManifest>>();
  const templates = new Map<string, ResolvedAsset<TemplateManifest>>();
  const components = new Map<string, ResolvedAsset<ComponentManifest>>();
  const componentsById = new Map<string, ResolvedAsset<ComponentManifest>>();
  const warnings: Diagnostic[] = [];

  const registerAny = (asset: ResolvedAsset): void => {
    switch (asset.manifest.kind) {
      case "theme":
        registerNonComponent(themes, asset as ResolvedAsset<ThemeManifest>);
        break;
      case "template":
        registerNonComponent(templates, asset as ResolvedAsset<TemplateManifest>);
        break;
      case "component":
        registerComponent(
          components,
          componentsById,
          asset as ResolvedAsset<ComponentManifest>,
          protectedComponents,
        );
        break;
    }
  };

  const tier4Packs = (options.pluginAssetPacks ?? []).filter((pack) => pack.tier === 4);
  const tier3Packs = (options.pluginAssetPacks ?? []).filter((pack) => pack.tier !== 4);
  const shouldScanBuiltinDir =
    options.builtinAssetsDir !== undefined ||
    (!options.disableDefaultBuiltinScan && tier4Packs.length === 0);

  // Tier 4: Built-in `assets/` (via `builtinAssetsPlugin` Tier-4 packs or standalone Vanilla scan)
  if (shouldScanBuiltinDir) {
    for (const [kind, subDir] of [
      ["theme", "themes"],
      ["template", "templates"],
      ["component", "components"],
    ] as const) {
      const assets = await scanAssetKindContainer({
        containerDir: join(builtinRoot, subDir),
        expectedKind: kind,
        tier: 4,
        ignoreEngines: options.ignoreEngines,
        warnings,
      });
      for (const asset of assets) registerAny(asset);
    }
  } else {
    const sortedTier4 = [...tier4Packs].sort((a, b) => a.dirPath.localeCompare(b.dirPath));
    for (const pack of sortedTier4) {
      const loaded = await loadValidatedAssetDirectory({
        dirPath: pack.dirPath,
        expectedKind: pack.kind,
        tier: 4,
        required: true,
        ignoreEngines: options.ignoreEngines,
        warnings,
      });
      if (loaded !== undefined) registerAny(loaded);
    }
  }

  // Tier 3: Cordis external plugin asset packs
  if (options.pluginAssetsDir !== undefined) {
    for (const [kind, subDir] of [
      ["theme", "themes"],
      ["template", "templates"],
      ["component", "components"],
    ] as const) {
      const assets = await scanAssetKindContainer({
        containerDir: join(options.pluginAssetsDir, subDir),
        expectedKind: kind,
        tier: 3,
        ignoreEngines: options.ignoreEngines,
        warnings,
      });
      for (const asset of assets) registerAny(asset);
    }
  }
  for (const pack of tier3Packs) {
    const loaded = await loadValidatedAssetDirectory({
      dirPath: pack.dirPath,
      expectedKind: pack.kind,
      tier: 3,
      required: true,
      ignoreEngines: options.ignoreEngines,
      warnings,
    });
    if (loaded !== undefined) registerAny(loaded);
  }
  for (const preResolved of options.pluginAssets ?? []) {
    registerAny({ ...preResolved, tier: 3 });
  }

  // Tier 2: Project `.lion-report/{themes,templates,components}/`
  for (const [kind, subDir] of [
    ["theme", "themes"],
    ["template", "templates"],
    ["component", "components"],
  ] as const) {
    const assets = await scanAssetKindContainer({
      containerDir: join(projectLionDir, subDir),
      expectedKind: kind,
      tier: 2,
      lockfile,
      ignoreEngines: options.ignoreEngines,
      warnings,
    });
    for (const asset of assets) registerAny(asset);
  }

  // Tier 1: Explicit CLI paths
  if (options.cliThemePath !== undefined) {
    registerAny(await resolveCliTheme(options.cliThemePath, options.ignoreEngines, warnings));
  }
  if (options.cliTemplatePath !== undefined) {
    const tpl = await loadValidatedAssetDirectory({
      dirPath: options.cliTemplatePath,
      expectedKind: "template",
      tier: 1,
      required: true,
      ignoreEngines: options.ignoreEngines,
      warnings,
    });
    if (tpl !== undefined) registerAny(tpl);
  }
  if (options.cliComponentPath !== undefined) {
    const comp = await loadValidatedAssetDirectory({
      dirPath: options.cliComponentPath,
      expectedKind: "component",
      tier: 1,
      required: true,
      ignoreEngines: options.ignoreEngines,
      warnings,
    });
    if (comp !== undefined) registerAny(comp);
  }

  return { themes, templates, components, componentsById, warnings };
}

/**
 * Resolves a theme or template reference (`@scope/slug` or bare `<slug>`) against `map`.
 * - Full `@scope/slug`: exact lookup.
 * - Bare `<slug>`: selects the highest winning tier (`1` -> `2` -> `3` -> `4`) containing `<slug>`.
 *   If multiple distinct `@scope/<slug>` assets exist in that same highest tier, throws
 *   `ambiguous-asset-name` (`exitCode: 2`) instructing the caller to pass explicit `@scope/<slug>`.
 */
export function lookupAssetByRef<T extends ThemeManifest | TemplateManifest>(
  map: ReadonlyMap<string, ResolvedAsset<T>>,
  ref: string,
  kindLabel: "theme" | "template",
): ResolvedAsset<T> | undefined {
  const trimmed = ref.trim();
  if (trimmed.startsWith("@")) {
    return map.get(trimmed);
  }

  const matches = [...map.values()].filter((asset) => asset.shortName === trimmed);
  if (matches.length === 0) {
    return undefined;
  }

  const bestTier = Math.min(...matches.map((m) => m.tier)) as AssetTier;
  const tierWinners = matches.filter((m) => m.tier === bestTier);
  if (tierWinners.length > 1) {
    const candidates = tierWinners
      .map((m) => m.id)
      .sort()
      .join(", ");
    const message = `Ambiguous ${kindLabel} short name "${trimmed}" matches multiple assets at tier ${String(bestTier)}: ${candidates}.`;
    throw new LionReportError({
      code: "ambiguous-asset-name",
      exitCode: 2,
      message,
      hint: `Specify the full scoped ID explicitly (for example: "${tierWinners[0]?.id ?? ""}").`,
      diagnostics: [{ severity: "error", code: "ambiguous-asset-name", message }],
    });
  }

  return tierWinners[0];
}

/**
 * Verifies that every component ID declared in `template.manifest.requires.components` is present
 * in the resolved `componentsById` map (`asset-dependency-missing`, `exitCode: 2`).
 */
export function verifyTemplateRequiredComponents(
  template: ResolvedAsset<TemplateManifest>,
  componentsById: ReadonlyMap<string, ResolvedAsset<ComponentManifest>>,
): void {
  const requiredIds = template.manifest.requires?.components ?? [];
  const missing = requiredIds.filter((id) => !componentsById.has(id));
  if (missing.length > 0) {
    const message = `Template "${template.id}" requires uninstalled component(s): ${missing.join(", ")}.`;
    throw new LionReportError({
      code: "asset-dependency-missing",
      exitCode: 2,
      message,
      hint: `Install missing component(s) via \`lion-report add\` or switch templates.`,
      diagnostics: [{ severity: "error", code: "asset-dependency-missing", message }],
    });
  }
}

export function getDefaultBuiltinAssetsDir(): string {
  return DEFAULT_BUILTIN_ASSETS_DIR;
}
