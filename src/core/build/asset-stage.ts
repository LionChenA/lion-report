import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { LionReportError } from "../errors.ts";
import type {
  PrimitiveDefinition,
  ReportCatalog,
  ReportConfig,
  ReportFrontmatter,
  ResolvedAsset,
  TemplateManifest,
  ThemeManifest,
} from "../types.ts";
import { resolveEffectiveBuildOptions } from "../config/index.ts";
import type { CliBuildFlags, EffectiveBuildOptions } from "../config/index.ts";
import { resolveAssetCatalog } from "../assets/index.ts";
import type { ResolvedAssetCatalog } from "../assets/index.ts";
import { BUILTIN_PRIMITIVES, createReportCatalog } from "../catalog/index.ts";
import { BUILTIN_TOKEN_SPECS, compileDesignMdTokens, compileTokenSpec } from "../tokens/index.ts";
import { loadCustomPrimitives } from "./primitive-assets.ts";
import { BASE_STYLES } from "./base-styles.ts";

export interface ResolveBuildAssetsInput {
  readonly cli: CliBuildFlags;
  readonly frontmatter: ReportFrontmatter;
  readonly config: ReportConfig;
  readonly entryDir: string;
  readonly projectRoot?: string | undefined;
  readonly userConfigDir?: string | undefined;
  readonly builtinAssetsDir?: string | undefined;
  readonly pluginAssets?: readonly ResolvedAsset[] | undefined;
  readonly pluginPrimitives?: readonly PrimitiveDefinition[] | undefined;
}

export interface ResolvedBuildAssets {
  readonly effective: EffectiveBuildOptions;
  readonly assetCatalog: ResolvedAssetCatalog;
  readonly themeAsset?: ResolvedAsset<ThemeManifest> | undefined;
  readonly templateAsset: ResolvedAsset<TemplateManifest>;
  readonly catalog: ReportCatalog;
  readonly inlineCss: string;
}

function themeLooksLikePath(theme: string): boolean {
  return /[\\/]/.test(theme) || theme.endsWith(".md");
}

export async function resolveBuildAssets(
  input: ResolveBuildAssetsInput,
): Promise<ResolvedBuildAssets> {
  const preliminary = resolveEffectiveBuildOptions({
    cli: input.cli,
    frontmatter: input.frontmatter,
    config: input.config,
  });

  let themePath: string | undefined;
  if (input.cli.theme !== undefined && themeLooksLikePath(input.cli.theme)) {
    themePath = resolve(input.projectRoot ?? process.cwd(), input.cli.theme);
  } else if (preliminary.theme !== input.cli.theme && themeLooksLikePath(preliminary.theme)) {
    themePath = resolve(input.entryDir, preliminary.theme);
  }
  if (themePath !== undefined) {
    try {
      await stat(themePath);
    } catch {
      const message = `Theme path not found: ${themePath}`;
      throw new LionReportError({
        code: "asset-not-found",
        exitCode: 2,
        message,
        diagnostics: [{ severity: "error", code: "asset-not-found", message, file: themePath }],
      });
    }
  }

  const assetCatalog = await resolveAssetCatalog({
    cliThemePath: themePath,
    projectRoot: input.projectRoot,
    userConfigDir: input.userConfigDir,
    builtinAssetsDir: input.builtinAssetsDir,
    pluginAssets: input.pluginAssets,
  });

  const templateAsset = assetCatalog.templates.get(preliminary.template);
  if (templateAsset === undefined) {
    const message = `Template "${preliminary.template}" not found in any asset tier`;
    throw new LionReportError({
      code: "asset-not-found",
      exitCode: 2,
      message,
      hint: "Resolve a template via --template, frontmatter template, or .lion-report/templates/.",
      diagnostics: [{ severity: "error", code: "asset-not-found", message }],
    });
  }

  const effective = resolveEffectiveBuildOptions({
    cli: input.cli,
    frontmatter: input.frontmatter,
    config: input.config,
    templateDefaultToc: templateAsset.manifest.defaultToc,
  });

  const resolvedThemeKey = themeLooksLikePath(preliminary.theme)
    ? "cli-design-md"
    : preliminary.theme;
  const themeAsset = assetCatalog.themes.get(resolvedThemeKey);
  let tokenCss: string;
  let extraCss = "";
  if (themeAsset !== undefined) {
    tokenCss = compileDesignMdTokens(
      await readFile(themeAsset.entryPath, "utf8"),
      themeAsset.entryPath,
    );
    if (themeAsset.extraCssPath !== undefined) {
      extraCss = await readFile(themeAsset.extraCssPath, "utf8");
    }
  } else if (resolvedThemeKey === "editorial" || resolvedThemeKey === "technical") {
    tokenCss = compileTokenSpec(BUILTIN_TOKEN_SPECS[resolvedThemeKey]);
  } else {
    const message = `Theme "${effective.theme}" not found in any asset tier and is not a built-in palette`;
    throw new LionReportError({
      code: "asset-not-found",
      exitCode: 2,
      message,
      hint: "Built-in themes: editorial, technical. Named themes resolve through the 5-tier AssetResolver.",
      diagnostics: [{ severity: "error", code: "asset-not-found", message }],
    });
  }

  const customPrimitives = await loadCustomPrimitives(assetCatalog.components);
  const pluginPrimitives = input.pluginPrimitives ?? [];
  const allowOverrideNames = new Set([
    ...BUILTIN_PRIMITIVES.map((def) => def.name),
    ...customPrimitives.map((def) => def.name),
    ...pluginPrimitives.map((def) => def.name),
  ]);
  const catalog = createReportCatalog(
    [...BUILTIN_PRIMITIVES, ...pluginPrimitives, ...customPrimitives],
    { allowOverrideNames },
  );
  const inlineCss = [tokenCss, BASE_STYLES, extraCss].filter((part) => part !== "").join("\n");

  return {
    effective,
    assetCatalog,
    themeAsset,
    templateAsset,
    catalog,
    inlineCss,
  };
}
