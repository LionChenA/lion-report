import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { resolveAssetCatalog } from "../assets/index.ts";
import { errnoStyleCode } from "../build/fs-utils.ts";
import { assembleResolvedPrimitiveCatalog } from "../catalog/index.ts";
import { loadReportConfig } from "../config/index.ts";
import type { PipelineHooks } from "../plugins/types.ts";
import { generateShowcaseBundle } from "./generator.ts";
import type { ShowcaseBundle } from "./generator.ts";

export const GUIDE_ZH_FILENAME = "guide.zh.mdx";
export const GUIDE_EN_FILENAME = "guide.en.mdx";
export const SHOWCASE_SVG_FILENAME = "showcase.svg";

export interface BuildProjectShowcaseOptions {
  readonly projectRoot?: string | undefined;
  readonly builtinAssetsDir?: string | undefined;
  readonly configPath?: string | undefined;
  readonly hooks?: PipelineHooks | undefined;
  readonly ignoreEngines?: boolean | undefined;
  readonly template?: string | undefined;
  readonly theme?: string | undefined;
}

export interface MaterializedShowcasePaths {
  readonly guideZhPath: string;
  readonly guideEnPath: string;
  readonly showcaseSvgPath: string;
  readonly updated: boolean;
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

export async function buildProjectShowcaseBundle(
  options: BuildProjectShowcaseOptions = {},
): Promise<ShowcaseBundle> {
  const projectRoot = resolve(options.projectRoot ?? process.cwd());
  const config = await loadReportConfig({
    explicitConfigPath: options.configPath,
    projectRoot,
    ignoreEngines: options.ignoreEngines,
  });
  const assetCatalog = await resolveAssetCatalog({
    projectRoot,
    builtinAssetsDir: options.builtinAssetsDir,
    pluginAssetPacks: options.hooks?.assetPacks,
    ignoreEngines: options.ignoreEngines,
  });
  const catalog = await assembleResolvedPrimitiveCatalog({
    componentAssets: assetCatalog.components.values(),
    staticComponents: options.hooks?.staticComponents,
  });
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
