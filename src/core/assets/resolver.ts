import { readdir, readFile, stat } from "node:fs/promises";
import type { Dirent } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { LionReportError } from "../errors.ts";
import type {
  AssetManifest,
  AssetTier,
  ComponentManifest,
  ResolvedAsset,
  TemplateManifest,
  ThemeManifest,
} from "../types.ts";
import { parseAssetManifest } from "./manifest.ts";

const DEFAULT_BUILTIN_ASSETS_DIR = fileURLToPath(new URL("../../../assets", import.meta.url));
const PROTECTED_BUILTIN_COMPONENTS: ReadonlySet<string> = new Set([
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
  readonly userConfigDir?: string | undefined;
  readonly pluginAssetsDir?: string | undefined;
  readonly pluginAssets?: readonly ResolvedAsset[] | undefined;
  readonly builtinAssetsDir?: string | undefined;
  readonly protectedComponentNames?: ReadonlySet<string> | undefined;
}

export interface ResolvedAssetCatalog {
  readonly themes: ReadonlyMap<string, ResolvedAsset<ThemeManifest>>;
  readonly templates: ReadonlyMap<string, ResolvedAsset<TemplateManifest>>;
  readonly components: ReadonlyMap<string, ResolvedAsset<ComponentManifest>>;
}

function errnoCode(error: unknown): string | undefined {
  if (!(error instanceof Error) || !("code" in error)) return undefined;
  const code: unknown = error.code;
  return typeof code === "string" ? code : undefined;
}

function manifestInvalid(message: string): LionReportError {
  return new LionReportError({ code: "asset-manifest-invalid", exitCode: 1, message });
}

async function readdirSafe(dir: string): Promise<Dirent[] | undefined> {
  try {
    return await readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (errnoCode(error) === "ENOENT") return undefined;
    throw error;
  }
}

async function readManifest(
  dirPath: string,
  tier: AssetTier,
  required: boolean,
): Promise<ResolvedAsset | undefined> {
  const manifestPath = join(dirPath, "manifest.json");
  let text: string;
  try {
    text = await readFile(manifestPath, "utf8");
  } catch (error) {
    if (errnoCode(error) === "ENOENT") {
      if (required)
        throw manifestInvalid(`No manifest.json in explicit asset directory: ${dirPath}`);
      return undefined;
    }
    throw manifestInvalid(
      `Cannot read ${manifestPath}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const manifest = parseAssetManifest(text, manifestPath);
  return {
    manifest,
    tier,
    dirPath,
    entryPath: join(dirPath, manifest.entry),
    ...(manifest.kind === "theme" && manifest.extraCss !== undefined
      ? { extraCssPath: join(dirPath, manifest.extraCss) }
      : {}),
  };
}

async function scanAssetDir(
  containerDir: string | undefined,
  tier: AssetTier,
): Promise<ResolvedAsset[]> {
  if (containerDir === undefined) return [];
  const entries = await readdirSafe(containerDir);
  if (entries === undefined) return [];
  const found: ResolvedAsset[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const asset = await readManifest(join(containerDir, entry.name), tier, false);
    if (asset !== undefined) found.push(asset);
  }
  return found.sort((a, b) => a.manifest.name.localeCompare(b.manifest.name));
}

function register<T extends AssetManifest>(
  map: Map<string, ResolvedAsset<T>>,
  asset: ResolvedAsset<T>,
  protectedComponents: ReadonlySet<string>,
): void {
  const name = asset.manifest.name;
  const existing = map.get(name);
  if (existing !== undefined && existing.tier === asset.tier) {
    const code = asset.manifest.kind === "component" ? "duplicate-primitive" : "duplicate-asset";
    const message = `Duplicate ${asset.manifest.kind} name "${name}" within tier ${asset.tier}: ${existing.dirPath} vs ${asset.dirPath}`;
    throw new LionReportError({
      code,
      exitCode: 1,
      message,
      diagnostics: [{ severity: "error", code, message }],
    });
  }
  const overridesBuiltin =
    asset.manifest.kind === "component" && asset.tier < 5 && protectedComponents.has(name);
  if (
    (existing !== undefined || overridesBuiltin) &&
    asset.manifest.kind === "component" &&
    asset.manifest.override !== true
  ) {
    const targetTier = existing !== undefined ? existing.tier : 5;
    const message = `Component "${name}" at tier ${asset.tier} overrides tier-${targetTier} primitive without "override": true`;
    throw new LionReportError({
      code: "component-override-forbidden",
      exitCode: 1,
      message,
      diagnostics: [{ severity: "error", code: "component-override-forbidden", message }],
    });
  }
  map.set(name, asset);
}

async function resolveCliTheme(targetPath: string): Promise<ResolvedAsset | undefined> {
  let info;
  try {
    info = await stat(targetPath);
  } catch {
    throw manifestInvalid(`Explicit CLI theme path not found: ${targetPath}`);
  }
  if (info.isFile()) {
    const entry = basename(targetPath);
    const manifest: ThemeManifest = {
      kind: "theme",
      schemaVersion: 1,
      name: "cli-design-md",
      version: "0.0.0",
      description: `Direct CLI DESIGN.md theme (${entry})`,
      entry,
    };
    return { manifest, tier: 1, dirPath: dirname(targetPath), entryPath: targetPath };
  }
  return readManifest(targetPath, 1, true);
}

function tierRoots(
  tier: Exclude<AssetTier, 1>,
  options: AssetResolverOptions,
  projectRoot: string,
  userRoot: string,
  builtinRoot: string,
): { theme?: string | undefined; template?: string | undefined; component?: string | undefined } {
  switch (tier) {
    case 2:
      return {
        theme: join(projectRoot, ".lion-report", "themes"),
        template: join(projectRoot, ".lion-report", "templates"),
        component: join(projectRoot, ".lion-report", "components"),
      };
    case 3:
      return {
        theme: join(userRoot, "themes"),
        template: join(userRoot, "templates"),
        component: join(userRoot, "components"),
      };
    case 4: {
      if (options.pluginAssetsDir === undefined) return {};
      return {
        theme: join(options.pluginAssetsDir, "themes"),
        template: join(options.pluginAssetsDir, "templates"),
        component: join(options.pluginAssetsDir, "components"),
      };
    }
    case 5:
      return {
        theme: join(builtinRoot, "themes"),
        template: join(builtinRoot, "templates"),
        component: join(builtinRoot, "components"),
      };
  }
}

export async function resolveAssetCatalog(
  options: AssetResolverOptions = {},
): Promise<ResolvedAssetCatalog> {
  const projectRoot = options.projectRoot ?? process.cwd();
  const userRoot = options.userConfigDir ?? join(homedir(), ".config", "lion-report");
  const builtinRoot = options.builtinAssetsDir ?? DEFAULT_BUILTIN_ASSETS_DIR;
  const protectedComponents = options.protectedComponentNames ?? PROTECTED_BUILTIN_COMPONENTS;
  const themes = new Map<string, ResolvedAsset<ThemeManifest>>();
  const templates = new Map<string, ResolvedAsset<TemplateManifest>>();
  const components = new Map<string, ResolvedAsset<ComponentManifest>>();
  const registerAny = (asset: ResolvedAsset): void => {
    switch (asset.manifest.kind) {
      case "theme":
        register(themes, { ...asset, manifest: asset.manifest }, protectedComponents);
        break;
      case "template":
        register(templates, { ...asset, manifest: asset.manifest }, protectedComponents);
        break;
      case "component":
        register(components, { ...asset, manifest: asset.manifest }, protectedComponents);
        break;
    }
  };
  for (const tier of [5, 4, 3, 2] as const) {
    const roots = tierRoots(tier, options, projectRoot, userRoot, builtinRoot);
    for (const kind of ["theme", "template", "component"] as const) {
      for (const asset of await scanAssetDir(roots[kind], tier)) registerAny(asset);
    }
    if (tier === 4 && options.pluginAssets !== undefined) {
      for (const asset of options.pluginAssets) registerAny({ ...asset, tier: 4 });
    }
  }
  if (options.cliThemePath !== undefined) {
    const themeAsset = await resolveCliTheme(options.cliThemePath);
    if (themeAsset !== undefined) registerAny(themeAsset);
  }
  for (const dir of [options.cliTemplatePath, options.cliComponentPath]) {
    if (dir === undefined) continue;
    const asset = await readManifest(dir, 1, true);
    if (asset !== undefined) registerAny(asset);
  }
  return { themes, templates, components };
}
