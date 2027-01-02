import { readFile } from "node:fs/promises";
import { dirname, extname, resolve } from "node:path";
import type { ResolvedAssetCatalog } from "../assets/index.ts";
import { extractTocEntries, validateBilingualPair } from "../bilingual/index.ts";
import { loadReportConfigWithMeta, parseDocumentFrontmatter } from "../config/index.ts";
import type { CliBuildFlags, ReportConfigOverrides } from "../config/index.ts";
import { LionReportError } from "../errors.ts";
import { runGate } from "../gate/index.ts";
import type { MdNode } from "../gate/index.ts";
import { createMediaBudgetTracker, validateAndInlineMedia } from "../media/index.ts";
import type { InlinedMedia, MediaBudgetTracker } from "../media/index.ts";
import { createKatexMathRenderer, createKatexSyntaxExtension } from "../plugins/katex.ts";
import { createShikiCodeBlockRenderer, isPlainTextCodeFence } from "../plugins/shiki.ts";
import type { CodeBlockRenderer, PipelineHooks } from "../plugins/types.ts";
import type {
  Diagnostic,
  ReportCatalog,
  ReportConfig,
  ReportFrontmatter,
  ReportLang,
  ResolvedAsset,
  TemplateManifest,
  ThemeManifest,
} from "../types.ts";
import { resolveBuildAssets } from "./asset-stage.ts";
import { assembleRenderContext } from "./context.ts";
import type { ReportRenderContext } from "./context.ts";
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
  readonly builtinAssetsDir?: string | undefined;
  readonly hooks?: PipelineHooks | undefined;
  readonly ignoreEngines?: boolean | undefined;
}

export interface DocParse {
  readonly frontmatter: ReportFrontmatter;
  readonly gateBody: string;
  readonly ast?: MdNode | undefined;
  readonly dir: string;
  readonly ext: string;
  readonly source: string;
  readonly sourcePath: string;
}

export interface CheckReportResult {
  readonly config: ReportConfig;
  readonly resolvedProjectRoot: string;
  readonly hooks: PipelineHooks;
  readonly diagnostics: readonly Diagnostic[];
  readonly lang: ReportLang;
  readonly altLang?: ReportLang | undefined;
  readonly theme: string;
  readonly template: string;
  readonly catalog: ReportCatalog;
  readonly assetCatalog: ResolvedAssetCatalog;
  readonly themeAsset?: ResolvedAsset<ThemeManifest> | undefined;
  readonly templateAsset: ResolvedAsset<TemplateManifest>;
  readonly templateLayoutLiquid: string;
  readonly templateStyleCss: string;
  readonly templatePrintCss: string;
  readonly context: ReportRenderContext;
  readonly dataUris: readonly InlinedMedia[];
  readonly primaryMediaBySrc: ReadonlyMap<string, string>;
  readonly altMediaBySrc: ReadonlyMap<string, string>;
  readonly mediaTracker: MediaBudgetTracker;
  readonly primary: DocParse;
  readonly alt?: DocParse | undefined;
}

export function createDefaultPipelineHooksForConfig(config: ReportConfig): PipelineHooks {
  return {
    syntaxExtensions: config.features.katex !== false ? [createKatexSyntaxExtension()] : [],
    codeBlockRenderers: config.features.shiki ? [createShikiCodeBlockRenderer()] : [],
    mathRenderers:
      config.features.katex !== false
        ? [createKatexMathRenderer({ output: config.features.katex })]
        : [],
  };
}

async function collectCodeBlockPreflightDiagnostics(
  root: MdNode | undefined,
  filePath: string,
  renderers: readonly CodeBlockRenderer[],
): Promise<Diagnostic[]> {
  if (root === undefined || renderers.length === 0) return [];
  const sorted = [...renderers].sort((a, b) => b.priority - a.priority);
  const diagnostics: Diagnostic[] = [];
  const codeNodes: MdNode[] = [];

  function visit(node: MdNode): void {
    if (node.type === "code") {
      codeNodes.push(node);
      return;
    }
    for (const child of node.children ?? []) {
      visit(child);
    }
  }

  visit(root);

  for (const node of codeNodes) {
    const rawLang = (node.lang ?? "").trim();
    if (isPlainTextCodeFence(rawLang)) {
      continue;
    }
    const lower = rawLang.toLowerCase();
    const matchingRenderer = sorted.find((r) => {
      if (Array.isArray(r.languages)) {
        return r.languages.some((item) => item.toLowerCase() === lower);
      }
      return r.supportsLanguage !== undefined ? r.supportsLanguage(rawLang) : true;
    });

    if (matchingRenderer === undefined) {
      diagnostics.push({
        severity: "warning",
        code: "shiki-lang-unlisted",
        message: `Code fence language "${rawLang}" is not in the 25 built-in Shiki languages; rendered as plain text.`,
        file: filePath,
        line: node.position?.start?.line,
        column: node.position?.start?.column,
        hint: "Install and enable @lion-report/plugin-shiki-full in .lion-report/config.json if highlighting for this language is needed.",
      });
      continue;
    }

    if (matchingRenderer.validate !== undefined) {
      const validated = await matchingRenderer.validate({
        code: node.value ?? "",
        lang: rawLang,
        meta: node.meta ?? undefined,
        file: filePath,
        line: node.position?.start?.line,
      });
      if (validated !== undefined) {
        diagnostics.push(...validated);
      }
    }
  }

  return diagnostics;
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
  const entryDir = dirname(resolve(options.entryPath));
  const entryExt = extname(options.entryPath).toLowerCase();

  const {
    config,
    resolvedProjectRoot,
    warnings: configWarnings,
  } = await loadReportConfigWithMeta({
    cliOverrides: { defaults: cliDefaultsFrom(options) },
    explicitConfigPath: options.configPath,
    projectRoot: options.projectRoot ?? entryDir,
    ignoreEngines: options.ignoreEngines,
  });

  const hooks = options.hooks ?? createDefaultPipelineHooksForConfig(config);
  const parsed = parseDocumentFrontmatter(source, options.entryPath);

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
    projectRoot: resolvedProjectRoot,
    builtinAssetsDir: options.builtinAssetsDir,
    hooks,
    ignoreEngines: options.ignoreEngines,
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
    const pair = validateBilingualPair(parsed.frontmatter, altParsed.frontmatter, {
      cli,
      config,
      templateDefaultTheme: resolvedAssets.templateAsset.manifest.defaultTheme,
    });
    lang = pair.lang;
    altLang = pair.altLang;
  }

  const primaryMode = entryExt === ".md" ? "md" : "mdx";
  const altMode = altExt === ".md" ? "md" : "mdx";
  const primaryBody = parsed.body;
  const altBody = altParsed === undefined ? "" : altParsed.body;

  const primaryGate = runGate(primaryBody, resolvedAssets.catalog, {
    mode: primaryMode,
    syntaxExtensions: hooks.syntaxExtensions,
  });
  const altGate = bilingual
    ? runGate(altBody, resolvedAssets.catalog, {
        mode: altMode,
        syntaxExtensions: hooks.syntaxExtensions,
      })
    : undefined;

  const gateDiagnostics: Diagnostic[] = [
    ...primaryGate.diagnostics.map((d) => ({ ...d, file: d.file ?? options.entryPath })),
    ...(altGate !== undefined && options.altPath !== undefined
      ? altGate.diagnostics.map((d) => ({ ...d, file: d.file ?? options.altPath }))
      : []),
  ];
  if (gateDiagnostics.some((d) => d.severity === "error")) {
    const firstSyntaxErr = gateDiagnostics.find((d) => d.code === "mdx-syntax-error");
    throw new LionReportError({
      code: firstSyntaxErr !== undefined ? "mdx-syntax-error" : "safe-mdx-gate-failed",
      exitCode: 1,
      message:
        firstSyntaxErr !== undefined
          ? firstSyntaxErr.message
          : "Safe MDX gate rejected the report body",
      diagnostics: gateDiagnostics,
      hint:
        firstSyntaxErr?.hint ??
        "Fix every error diagnostic; warnings (body-h1-warning) do not block the build.",
    });
  }

  const tracker = createMediaBudgetTracker(config.limits);
  const mediaOptions = {
    budgetTracker: tracker,
    maxImageBytes: config.limits.maxImageBytes,
    maxTotalImageBytes: config.limits.maxTotalImageBytes,
    mediaOptimizers: hooks.mediaOptimizers,
  };
  const primaryInlined = await validateAndInlineMedia(
    primaryGate.mediaRefs.map((ref) => ref.src),
    { baseDir: entryDir, ...mediaOptions },
  );
  const altInlined =
    altGate !== undefined && altDir !== undefined
      ? await validateAndInlineMedia(
          altGate.mediaRefs.map((ref) => ref.src),
          { baseDir: altDir, ...mediaOptions },
        )
      : [];

  const dataUris: InlinedMedia[] = [...primaryInlined, ...altInlined];
  const primaryMediaBySrc = new Map(primaryInlined.map((m) => [m.rawSrc, m.dataUri]));
  const altMediaBySrc = new Map(altInlined.map((m) => [m.rawSrc, m.dataUri]));

  const primaryToc = extractTocEntries(primaryGate.ast, {
    langPrefix: bilingual ? lang : undefined,
  });
  const altToc =
    bilingual && altLang !== undefined
      ? extractTocEntries(altGate?.ast, { langPrefix: altLang })
      : [];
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

  const codeBlockDiagnostics = [
    ...(await collectCodeBlockPreflightDiagnostics(
      primaryGate.ast,
      options.entryPath,
      hooks.codeBlockRenderers ?? [],
    )),
    ...(altGate !== undefined && options.altPath !== undefined
      ? await collectCodeBlockPreflightDiagnostics(
          altGate.ast,
          options.altPath,
          hooks.codeBlockRenderers ?? [],
        )
      : []),
  ];
  if (codeBlockDiagnostics.some((d) => d.severity === "error")) {
    const firstErr = codeBlockDiagnostics.find((d) => d.severity === "error");
    throw new LionReportError({
      code: firstErr?.code ?? "plugin-render-failed",
      exitCode: 1,
      message: firstErr?.message ?? "Code block plugin preflight validation failed.",
      diagnostics: codeBlockDiagnostics,
      hint: firstErr?.hint,
    });
  }
  const codeLangWarnings = codeBlockDiagnostics.filter((d) => d.severity === "warning");

  const primary: DocParse = {
    frontmatter: parsed.frontmatter,
    gateBody: primaryBody,
    ast: primaryGate.ast,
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
          ast: altGate?.ast,
          dir: altDir,
          ext: altExt,
          source: altSource ?? "",
          sourcePath: options.altPath,
        };

  return {
    config,
    resolvedProjectRoot,
    hooks,
    diagnostics: [
      ...configWarnings,
      ...resolvedAssets.warnings,
      ...gateDiagnostics.filter((d) => d.severity === "warning"),
      ...codeLangWarnings,
    ],
    lang,
    altLang,
    theme: resolvedAssets.effective.theme,
    template: resolvedAssets.effective.template,
    catalog: resolvedAssets.catalog,
    assetCatalog: resolvedAssets.assetCatalog,
    themeAsset: resolvedAssets.themeAsset,
    templateAsset: resolvedAssets.templateAsset,
    templateLayoutLiquid: resolvedAssets.templateLayoutLiquid,
    templateStyleCss: resolvedAssets.templateStyleCss,
    templatePrintCss: resolvedAssets.templatePrintCss,
    context,
    dataUris,
    primaryMediaBySrc,
    altMediaBySrc,
    mediaTracker: tracker,
    primary,
    alt,
  };
}
