import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { resolveAssetCatalog } from "../assets/index.ts";
import { errnoStyleCode } from "../build/fs-utils.ts";
import { loadCustomPrimitives } from "../build/primitive-assets.ts";
import { BUILTIN_PRIMITIVES, createReportCatalog } from "../catalog/index.ts";
import { loadReportConfig } from "../config/index.ts";
import type { PrimitiveDefinition, ResolvedAsset } from "../types.ts";
import { generateShowcaseBundle } from "./generator.ts";
import type { ShowcaseBundle } from "./generator.ts";

export const GUIDE_ZH_FILENAME = "guide.zh.mdx";
export const GUIDE_EN_FILENAME = "guide.en.mdx";
export const SHOWCASE_SVG_FILENAME = "showcase.svg";

export interface BuildProjectShowcaseOptions {
  readonly projectRoot?: string | undefined;
  readonly userConfigDir?: string | undefined;
  readonly builtinAssetsDir?: string | undefined;
  readonly configPath?: string | undefined;
  readonly pluginAssets?: readonly ResolvedAsset[] | undefined;
  readonly pluginPrimitives?: readonly PrimitiveDefinition[] | undefined;
  readonly template?: string | undefined;
  readonly theme?: string | undefined;
}

export interface MaterializedShowcasePaths {
  readonly guideZhPath: string;
  readonly guideEnPath: string;
  readonly showcaseSvgPath: string;
  readonly updated: boolean;
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await stat(filePath);
    return true;
  } catch {
    return false;
  }
}

async function writeIfChanged(filePath: string, nextContent: string): Promise<boolean> {
  try {
    const current = await readFile(filePath, "utf8");
    if (current === nextContent) return false;
  } catch (error) {
    if (errnoStyleCode(error) !== "ENOENT") throw error;
  }
  await writeFile(filePath, nextContent, "utf8");
  return true;
}

export function isGeneratedShowcaseFile(filePath: string, lionReportDir: string): boolean {
  const resolved = resolve(filePath);
  return (
    resolved === join(lionReportDir, GUIDE_ZH_FILENAME) ||
    resolved === join(lionReportDir, GUIDE_EN_FILENAME) ||
    resolved === join(lionReportDir, SHOWCASE_SVG_FILENAME)
  );
}

export async function buildProjectShowcaseBundle(
  options: BuildProjectShowcaseOptions = {},
): Promise<ShowcaseBundle> {
  const projectRoot = resolve(options.projectRoot ?? process.cwd());
  const config = await loadReportConfig({
    explicitConfigPath: options.configPath,
    projectRoot,
    userConfigDir: options.userConfigDir,
  });
  const assetCatalog = await resolveAssetCatalog({
    projectRoot,
    userConfigDir: options.userConfigDir,
    builtinAssetsDir: options.builtinAssetsDir,
    pluginAssets: options.pluginAssets,
  });
  const customPrimitives = await loadCustomPrimitives(assetCatalog.components);
  const pluginPrimitives = options.pluginPrimitives ?? [];
  const allowOverrideNames = new Set([
    ...BUILTIN_PRIMITIVES.map((def) => def.name),
    ...customPrimitives.map((def) => def.name),
    ...pluginPrimitives.map((def) => def.name),
  ]);
  const catalog = createReportCatalog(
    [...BUILTIN_PRIMITIVES, ...pluginPrimitives, ...customPrimitives],
    { allowOverrideNames },
  );
  return generateShowcaseBundle({
    catalog,
    assetCatalog,
    config,
    template: options.template,
    theme: options.theme,
    svgRelPath: `./${SHOWCASE_SVG_FILENAME}`,
  });
}

export async function materializeShowcaseFiles(
  targetDir: string,
  bundle: ShowcaseBundle,
): Promise<MaterializedShowcasePaths> {
  await mkdir(targetDir, { recursive: true });
  const guideZhPath = join(targetDir, GUIDE_ZH_FILENAME);
  const guideEnPath = join(targetDir, GUIDE_EN_FILENAME);
  const showcaseSvgPath = join(targetDir, SHOWCASE_SVG_FILENAME);
  const c1 = await writeIfChanged(guideZhPath, bundle.zhMdx);
  const c2 = await writeIfChanged(guideEnPath, bundle.enMdx);
  const c3 = await writeIfChanged(showcaseSvgPath, bundle.svg);
  return {
    guideZhPath,
    guideEnPath,
    showcaseSvgPath,
    updated: c1 || c2 || c3,
  };
}

export async function syncProjectGuideIfPresent(
  options: BuildProjectShowcaseOptions = {},
): Promise<MaterializedShowcasePaths | undefined> {
  const projectRoot = resolve(options.projectRoot ?? process.cwd());
  const lionReportDir = join(projectRoot, ".lion-report");
  const hasGuide =
    (await exists(join(lionReportDir, GUIDE_ZH_FILENAME))) ||
    (await exists(join(lionReportDir, GUIDE_EN_FILENAME)));
  if (!hasGuide) return undefined;
  const bundle = await buildProjectShowcaseBundle({ ...options, projectRoot });
  return materializeShowcaseFiles(lionReportDir, bundle);
}
