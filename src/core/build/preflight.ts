import { readFile } from "node:fs/promises";
import { dirname, extname, resolve } from "node:path";
import { LionReportError } from "../errors.ts";
import type {
  Diagnostic,
  PrimitiveDefinition,
  ReportCatalog,
  ReportConfig,
  ReportFrontmatter,
  ReportLang,
  ResolvedAsset,
  TemplateManifest,
  ThemeManifest,
} from "../types.ts";
import { loadReportConfig, parseDocumentFrontmatter } from "../config/index.ts";
import type { CliBuildFlags, ReportConfigOverrides } from "../config/index.ts";
import type { ResolvedAssetCatalog } from "../assets/index.ts";
import { extractTocEntries, validateBilingualPair } from "../bilingual/index.ts";
import { runGate } from "../gate/index.ts";
import { createMediaBudgetTracker, validateAndInlineMedia } from "../media/index.ts";
import type { InlinedMedia, MediaBudgetTracker } from "../media/index.ts";
import { assembleRenderContext } from "./context.ts";
import type { ReportRenderContext } from "./context.ts";
import { escapeBareBraces } from "./mdx-preprocess.ts";
import { resolveBuildAssets } from "./asset-stage.ts";
import { errnoStyleCode } from "./fs-utils.ts";

export interface CheckReportOptions {
  readonly entryPath: string;
  readonly altPath?: string | undefined;
  readonly lang?: ReportLang | undefined;
  readonly template?: string | undefined;
  readonly theme?: string | undefined;
  readonly toc?: boolean | undefined;
  readonly configPath?: string | undefined;
  readonly projectRoot?: string | undefined;
  readonly userConfigDir?: string | undefined;
  readonly builtinAssetsDir?: string | undefined;
  readonly pluginAssets?: readonly ResolvedAsset[] | undefined;
  readonly pluginPrimitives?: readonly PrimitiveDefinition[] | undefined;
}

export interface DocParse {
  readonly frontmatter: ReportFrontmatter;
  readonly gateBody: string;
  readonly dir: string;
  readonly ext: string;
  readonly source: string;
  readonly sourcePath: string;
}

export interface CheckReportResult {
  readonly config: ReportConfig;
  readonly diagnostics: readonly Diagnostic[];
  readonly lang: ReportLang;
  readonly altLang?: ReportLang | undefined;
  readonly theme: string;
  readonly template: string;
  readonly catalog: ReportCatalog;
  readonly assetCatalog: ResolvedAssetCatalog;
  readonly themeAsset?: ResolvedAsset<ThemeManifest> | undefined;
  readonly templateAsset: ResolvedAsset<TemplateManifest>;
  readonly context: ReportRenderContext;
  readonly dataUris: readonly InlinedMedia[];
  readonly mediaTracker: MediaBudgetTracker;
  readonly primary: DocParse;
  readonly alt?: DocParse | undefined;
}

async function readInput(path: string): Promise<string> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (errnoStyleCode(error) === "ENOENT") {
      const message = `Input file not found: ${path}`;
      throw new LionReportError({
        code: "input-not-found",
        exitCode: 2,
        message,
        diagnostics: [{ severity: "error", code: "input-not-found", message, file: path }],
      });
    }
    throw new LionReportError({
      code: "input-unreadable",
      exitCode: 3,
      message: `Input file unreadable: ${path}`,
    });
  }
}

function cliDefaultsFrom(options: CheckReportOptions): ReportConfigOverrides["defaults"] {
  const defaults: NonNullable<ReportConfigOverrides["defaults"]> = {};
  if (options.lang !== undefined) defaults.lang = options.lang;
  if (options.template !== undefined) defaults.template = options.template;
  if (options.theme !== undefined) defaults.theme = options.theme;
  if (options.toc !== undefined) defaults.toc = options.toc;
  return defaults;
}

export async function checkReport(options: CheckReportOptions): Promise<CheckReportResult> {
  const source = await readInput(options.entryPath);
  const config = await loadReportConfig({
    cliOverrides: { defaults: cliDefaultsFrom(options) },
    explicitConfigPath: options.configPath,
    projectRoot: options.projectRoot,
    userConfigDir: options.userConfigDir,
  });
  const parsed = parseDocumentFrontmatter(source, options.entryPath);
  const entryDir = dirname(resolve(options.entryPath));
  const entryExt = extname(options.entryPath).toLowerCase();

  const cli: CliBuildFlags = {
    lang: options.lang,
    template: options.template,
    theme: options.theme,
    toc: options.toc,
  };
  const resolvedAssets = await resolveBuildAssets({
    cli,
    frontmatter: parsed.frontmatter,
    config,
    entryDir,
    projectRoot: options.projectRoot,
    userConfigDir: options.userConfigDir,
    builtinAssetsDir: options.builtinAssetsDir,
    pluginAssets: options.pluginAssets,
    pluginPrimitives: options.pluginPrimitives,
  });

  const altSource = options.altPath === undefined ? undefined : await readInput(options.altPath);
  const altParsed =
    altSource === undefined || options.altPath === undefined
      ? undefined
      : parseDocumentFrontmatter(altSource, options.altPath);
  const bilingual = altParsed !== undefined;
  const altDir =
    altParsed !== undefined && options.altPath !== undefined
      ? dirname(resolve(options.altPath))
      : undefined;
  const altExt =
    altParsed !== undefined && options.altPath !== undefined
      ? extname(options.altPath).toLowerCase()
      : undefined;

  let lang = resolvedAssets.effective.lang;
  let altLang: ReportLang | undefined;
  if (bilingual && altParsed !== undefined) {
    const pair = validateBilingualPair(parsed.frontmatter, altParsed.frontmatter, { cli, config });
    lang = pair.lang;
    altLang = pair.altLang;
  }

  const primaryBody = entryExt === ".md" ? escapeBareBraces(parsed.body) : parsed.body;
  const altBody =
    altParsed === undefined
      ? ""
      : altExt === ".md"
        ? escapeBareBraces(altParsed.body)
        : altParsed.body;

  const primaryGate = runGate(primaryBody, resolvedAssets.catalog);
  const altGate = bilingual ? runGate(altBody, resolvedAssets.catalog) : undefined;
  const gateDiagnostics: Diagnostic[] = [
    ...primaryGate.diagnostics.map((d) => ({ ...d, file: d.file ?? options.entryPath })),
    ...(altGate !== undefined && options.altPath !== undefined
      ? altGate.diagnostics.map((d) => ({ ...d, file: d.file ?? options.altPath }))
      : []),
  ];
  if (gateDiagnostics.some((d) => d.severity === "error")) {
    throw new LionReportError({
      code: "safe-mdx-gate-failed",
      exitCode: 1,
      message: "Safe MDX gate rejected the report body",
      diagnostics: gateDiagnostics,
      hint: "Fix every error diagnostic; warnings (body-h1-warning) do not block the build.",
    });
  }

  const tracker = createMediaBudgetTracker(config.limits);
  const mediaOptions = {
    budgetTracker: tracker,
    maxImageBytes: config.limits.maxImageBytes,
    maxTotalImageBytes: config.limits.maxTotalImageBytes,
  };
  const dataUris: InlinedMedia[] = [
    ...(await validateAndInlineMedia(
      primaryGate.mediaRefs.map((ref) => ref.src),
      { baseDir: entryDir, ...mediaOptions },
    )),
    ...(altGate !== undefined && altDir !== undefined
      ? await validateAndInlineMedia(
          altGate.mediaRefs.map((ref) => ref.src),
          { baseDir: altDir, ...mediaOptions },
        )
      : []),
  ];

  const primaryToc = extractTocEntries(primaryBody, { langPrefix: bilingual ? lang : undefined });
  const altToc =
    bilingual && altLang !== undefined ? extractTocEntries(altBody, { langPrefix: altLang }) : [];
  const context = assembleRenderContext({
    bilingual,
    primaryFrontmatter: parsed.frontmatter,
    primaryLang: lang,
    altFrontmatter: altParsed?.frontmatter,
    altLang,
    toc: resolvedAssets.effective.toc,
    primaryTocEntries: primaryToc,
    altTocEntries: altToc,
    config,
    inlineCss: resolvedAssets.inlineCss,
  });

  const primary: DocParse = {
    frontmatter: parsed.frontmatter,
    gateBody: primaryBody,
    dir: entryDir,
    ext: entryExt,
    source,
    sourcePath: options.entryPath,
  };
  const alt: DocParse | undefined =
    altParsed === undefined ||
    altDir === undefined ||
    altExt === undefined ||
    options.altPath === undefined
      ? undefined
      : {
          frontmatter: altParsed.frontmatter,
          gateBody: altBody,
          dir: altDir,
          ext: altExt,
          source: altSource ?? "",
          sourcePath: options.altPath,
        };

  return {
    config,
    diagnostics: gateDiagnostics.filter((d) => d.severity === "warning"),
    lang,
    altLang,
    theme: resolvedAssets.effective.theme,
    template: resolvedAssets.effective.template,
    catalog: resolvedAssets.catalog,
    assetCatalog: resolvedAssets.assetCatalog,
    themeAsset: resolvedAssets.themeAsset,
    templateAsset: resolvedAssets.templateAsset,
    context,
    dataUris,
    mediaTracker: tracker,
    primary,
    alt,
  };
}
