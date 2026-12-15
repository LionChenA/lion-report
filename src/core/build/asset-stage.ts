import { readFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  lookupAssetByRef,
  resolveAssetCatalog,
  verifyTemplateRequiredComponents,
} from "../assets/index.ts";
import type { ResolvedAssetCatalog } from "../assets/index.ts";
import {
  BUILTIN_COMPONENT_EXAMPLES,
  createReportCatalog,
  loadPrimitiveFromComponentAsset,
  primitiveFromStaticDescriptor,
} from "../catalog/index.ts";
import { resolveEffectiveBuildOptions } from "../config/index.ts";
import type { CliBuildFlags, EffectiveBuildOptions } from "../config/index.ts";
import { LionReportError } from "../errors.ts";
import type { PipelineHooks } from "../plugins/types.ts";
import {
  deriveComponentHostTag,
  scopeComponentStylesheet,
  verifyStylesheetSecurity,
} from "../render/css-scope.ts";
import { createLockedLiquidEngine, parseLiquidTemplate } from "../render/liquid.ts";
import { BUILTIN_TOKEN_SPECS, compileDesignMdTokens, compileTokenSpec } from "../tokens/index.ts";
import type {
  Diagnostic,
  PrimitiveDefinition,
  ReportCatalog,
  ReportConfig,
  ReportFrontmatter,
  ResolvedAsset,
  TemplateManifest,
  ThemeManifest,
} from "../types.ts";
import { BASE_STYLES } from "./base-styles.ts";

const sharedStaticLiquid = createLockedLiquidEngine();

export interface ResolveBuildAssetsInput {
  readonly cli: CliBuildFlags;
  readonly frontmatter: ReportFrontmatter;
  readonly config: ReportConfig;
  readonly entryDir: string;
  readonly projectRoot?: string | undefined;
  readonly builtinAssetsDir?: string | undefined;
  readonly pluginAssets?: readonly ResolvedAsset[] | undefined;
  readonly pluginPrimitives?: readonly PrimitiveDefinition[] | undefined;
  readonly hooks?: PipelineHooks | undefined;
  readonly ignoreEngines?: boolean | undefined;
}

export interface ResolvedBuildAssets {
  readonly effective: EffectiveBuildOptions;
  readonly assetCatalog: ResolvedAssetCatalog;
  readonly themeAsset?: ResolvedAsset<ThemeManifest> | undefined;
  readonly templateAsset: ResolvedAsset<TemplateManifest>;
  readonly templateLayoutLiquid: string;
  readonly templateStyleCss: string;
  readonly templatePrintCss: string;
  readonly catalog: ReportCatalog;
  readonly inlineCss: string;
  readonly warnings: readonly Diagnostic[];
}

function themeLooksLikePath(theme: string): boolean {
  const trimmed = theme.trim();
  if (trimmed.startsWith("@")) return false;
  return /[\\/]/.test(trimmed) || trimmed.endsWith(".md");
}

async function resolveThemePathIfPresent(
  rawTheme: string | undefined,
  baseDir: string,
): Promise<string | undefined> {
  if (rawTheme === undefined || !themeLooksLikePath(rawTheme)) {
    return undefined;
  }
  const abs = resolve(baseDir, rawTheme);
  try {
    await stat(abs);
  } catch {
    const message = `Theme path not found: ${abs}`;
    throw new LionReportError({
      code: "asset-not-found",
      exitCode: 2,
      message,
      diagnostics: [{ severity: "error", code: "asset-not-found", message, file: abs }],
    });
  }
  return abs;
}

export async function resolveBuildAssets(
  input: ResolveBuildAssetsInput,
): Promise<ResolvedBuildAssets> {
  const preliminary = resolveEffectiveBuildOptions({
    cli: input.cli,
    frontmatter: input.frontmatter,
    config: input.config,
  });

  const cliThemePath =
    input.cli.theme !== undefined && themeLooksLikePath(input.cli.theme)
      ? await resolveThemePathIfPresent(input.cli.theme, input.projectRoot ?? process.cwd())
      : preliminary.theme !== input.cli.theme && themeLooksLikePath(preliminary.theme)
        ? await resolveThemePathIfPresent(preliminary.theme, input.entryDir)
        : undefined;

  const assetCatalog = await resolveAssetCatalog({
    cliThemePath,
    projectRoot: input.projectRoot,
    builtinAssetsDir: input.builtinAssetsDir,
    disableDefaultBuiltinScan:
      input.hooks?.assetPacks !== undefined && input.builtinAssetsDir === undefined,
    pluginAssetPacks: input.hooks?.assetPacks,
    pluginAssets: input.pluginAssets,
    ignoreEngines: input.ignoreEngines,
  });

  const templateAsset = lookupAssetByRef(assetCatalog.templates, preliminary.template, "template");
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

  verifyTemplateRequiredComponents(templateAsset, assetCatalog.componentsById);

  const layoutPath = join(templateAsset.dirPath, "layout.liquid");
  const templateLayoutLiquid = await readFile(layoutPath, "utf8");
  parseLiquidTemplate(sharedStaticLiquid, templateLayoutLiquid, layoutPath);

  const templateStylePath = join(templateAsset.dirPath, "style.css");
  const templateStyleCss = await readFile(templateStylePath, "utf8");
  verifyStylesheetSecurity(templateStyleCss, templateStylePath);

  let templatePrintCss = "";
  if (templateAsset.files.includes("print.css")) {
    const printPath = join(templateAsset.dirPath, "print.css");
    templatePrintCss = await readFile(printPath, "utf8");
    verifyStylesheetSecurity(templatePrintCss, printPath);
  }

  const effective = resolveEffectiveBuildOptions({
    cli: input.cli,
    frontmatter: input.frontmatter,
    config: input.config,
    templateDefaultToc: templateAsset.manifest.defaultToc,
    templateDefaultTheme: templateAsset.manifest.defaultTheme,
  });

  let themeAsset: ResolvedAsset<ThemeManifest> | undefined;
  if (cliThemePath !== undefined) {
    themeAsset =
      assetCatalog.themes.get("@cli/design-md") ??
      [...assetCatalog.themes.values()].find((item) => item.tier === 1);
  } else {
    themeAsset = lookupAssetByRef(assetCatalog.themes, effective.theme, "theme");
  }

  let tokenCss: string;
  let extraThemeCss = "";
  if (themeAsset !== undefined) {
    const designMdPath = themeAsset.directDesignMdPath ?? join(themeAsset.dirPath, "DESIGN.md");
    tokenCss = compileDesignMdTokens(await readFile(designMdPath, "utf8"), designMdPath);
    if (themeAsset.files.includes("theme.css") && themeAsset.directDesignMdPath === undefined) {
      const themeCssPath = join(themeAsset.dirPath, "theme.css");
      extraThemeCss = await readFile(themeCssPath, "utf8");
      verifyStylesheetSecurity(extraThemeCss, themeCssPath);
    }
  } else if (effective.theme === "editorial" || effective.theme === "technical") {
    tokenCss = compileTokenSpec(BUILTIN_TOKEN_SPECS[effective.theme]);
  } else {
    const message = `Theme "${effective.theme}" not found in any asset tier and is not a built-in palette`;
    throw new LionReportError({
      code: "asset-not-found",
      exitCode: 2,
      message,
      hint: "Built-in themes: editorial, technical. Named themes resolve through the 4-tier AssetResolver.",
      diagnostics: [{ severity: "error", code: "asset-not-found", message }],
    });
  }

  const resolvedComponentPrimitives: PrimitiveDefinition[] = [];
  for (const compAsset of assetCatalog.components.values()) {
    const loaded = await loadPrimitiveFromComponentAsset(
      compAsset,
      BUILTIN_COMPONENT_EXAMPLES[compAsset.manifest.tagName],
    );
    if (loaded.styleCss !== undefined) {
      const hostTag = loaded.hostTag ?? deriveComponentHostTag(compAsset.id);
      scopeComponentStylesheet({
        css: loaded.styleCss,
        hostTag,
        componentKind: loaded.kind,
        file: join(compAsset.dirPath, "style.css"),
      });
    }
    resolvedComponentPrimitives.push(loaded);
  }

  const staticPluginPrimitives = (input.hooks?.staticComponents ?? []).map((desc) => {
    const def = primitiveFromStaticDescriptor(desc);
    if (def.styleCss !== undefined && def.hostTag !== undefined) {
      scopeComponentStylesheet({
        css: def.styleCss,
        hostTag: def.hostTag,
        componentKind: def.kind,
        file: desc.id,
      });
    }
    return def;
  });

  const pluginPrimitives = input.pluginPrimitives ?? [];
  const allPrimitives = [
    ...staticPluginPrimitives,
    ...pluginPrimitives,
    ...resolvedComponentPrimitives,
  ];
  const allowOverrideNames = new Set(allPrimitives.map((def) => def.name));
  const catalog = createReportCatalog(allPrimitives, { allowOverrideNames });

  const inlineCss = [tokenCss, BASE_STYLES, extraThemeCss]
    .filter((part) => part !== "")
    .join("\n\n");

  return {
    effective,
    assetCatalog,
    themeAsset,
    templateAsset,
    templateLayoutLiquid,
    templateStyleCss,
    templatePrintCss,
    catalog,
    inlineCss,
    warnings: assetCatalog.warnings,
  };
}
