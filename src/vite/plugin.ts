import { existsSync } from "node:fs";
import { mkdtemp, realpath, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin, ViteDevServer } from "vite";
import type { CordisPluginHost } from "../cordis/plugin-host.ts";
import { resolveAssetCatalog } from "../core/assets/index.ts";
import { errnoStyleCode } from "../core/build/fs-utils.ts";
import { checkReport } from "../core/build/preflight.ts";
import { createBuiltinCatalog, formatCatalogPrompt } from "../core/catalog/index.ts";
import { loadReportConfigWithMeta } from "../core/config/index.ts";
import { LionReportError } from "../core/errors.ts";
import { inspectSingleFileHtml } from "../core/guard/html-inspect.ts";
import { canonicalizeBcp47, resolveUiLang } from "../core/i18n/index.ts";
import type {
  DevWorkbenchSnapshot,
  DevWorkbenchStatePatch,
  PipelineHooks,
} from "../core/plugins/types.ts";
import { compileCheckedReportToHtml } from "../core/render/compile-report.ts";
import { assembleSingleFileHtml } from "../core/render/html-document.ts";
import {
  GUIDE_EN_FILENAME,
  GUIDE_ZH_FILENAME,
  buildProjectShowcaseBundle,
  isGeneratedShowcaseFile,
  materializeShowcaseFiles,
  syncProjectGuideIfPresent,
} from "../core/showcase/index.ts";
import type { Diagnostic, PrimitiveDefinition, ReportLang, ResolvedAsset } from "../core/types.ts";
import {
  WORKBENCH_CLIENT_PUBLIC_PATH,
  WORKBENCH_EVENT_CSS_UPDATE,
  WORKBENCH_EVENT_PATCH_STATE,
  WORKBENCH_EVENT_SNAPSHOT,
  createViteWorkbenchEnhancer,
  withLocalizedWorkbenchLabels,
} from "./workbench.ts";

const PACKAGE_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const DIST_WORKBENCH_CLIENT = join(PACKAGE_ROOT, "dist", "vite", "workbench-client.js");
const SRC_WORKBENCH_CLIENT = join(PACKAGE_ROOT, "src", "vite", "workbench-client.ts");
const WORKBENCH_CLIENT_DISK_PATH = existsSync(DIST_WORKBENCH_CLIENT)
  ? DIST_WORKBENCH_CLIENT
  : SRC_WORKBENCH_CLIENT;

export interface LionReportVitePluginOptions {
  readonly entryPath?: string | undefined;
  readonly altPath?: string | undefined;
  readonly projectRoot?: string | undefined;
  readonly configPath?: string | undefined;
  readonly builtinAssetsDir?: string | undefined;
  readonly userConfigDir?: string | undefined;
  readonly theme?: string | undefined;
  readonly template?: string | undefined;
  readonly lang?: ReportLang | undefined;
  readonly uiLang?: string | undefined;
  readonly noPlayground?: boolean | undefined;
  readonly ignoreEngines?: boolean | undefined;
  readonly pluginAssets?: readonly ResolvedAsset[] | undefined;
  readonly pluginPrimitives?: readonly PrimitiveDefinition[] | undefined;
  readonly hooks?: PipelineHooks | undefined;
  readonly pluginHost?: CordisPluginHost | undefined;
}

function mergePipelineHooks(base: PipelineHooks, extra?: PipelineHooks): PipelineHooks {
  if (extra === undefined) return base;
  return {
    syntaxExtensions: [...(base.syntaxExtensions ?? []), ...(extra.syntaxExtensions ?? [])],
    codeBlockRenderers: [...(base.codeBlockRenderers ?? []), ...(extra.codeBlockRenderers ?? [])],
    mathRenderers: [...(base.mathRenderers ?? []), ...(extra.mathRenderers ?? [])],
    assetPacks:
      extra.assetPacks !== undefined
        ? [...(base.assetPacks ?? []), ...extra.assetPacks]
        : base.assetPacks,
    staticComponents: [...(base.staticComponents ?? []), ...(extra.staticComponents ?? [])],
    styleOptimizers: [...(base.styleOptimizers ?? []), ...(extra.styleOptimizers ?? [])],
    mediaOptimizers: [...(base.mediaOptimizers ?? []), ...(extra.mediaOptimizers ?? [])],
    devServerEnhancer: extra.devServerEnhancer ?? base.devServerEnhancer,
  };
}

function escapeHtmlText(raw: string): string {
  return raw.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function extractInlineCssFromHtml(html: string): string {
  const match = /<style\s+data-lr-styles>([\s\S]*?)<\/style>/i.exec(html);
  return match?.[1] ?? "";
}

function extractAssetsProvenanceFromHtml(html: string): string {
  const match = /<meta\s+name="lion-report-assets"\s+content="([^"]*)"\s*\/?>/i.exec(html);
  return match?.[1] ?? "";
}

function computeBodyStructureSignature(html: string): string {
  return html
    .replace(/<style\s+data-lr-styles>[\s\S]*?<\/style>/i, "<style data-lr-styles></style>")
    .replace(
      /<meta\s+name="lion-report-assets"\s+content="[^"]*"\s*\/?>/i,
      '<meta name="lion-report-assets" content="">',
    );
}

function buildFallbackErrorShellHtml(diagnostics: readonly Diagnostic[], uiLang: string): string {
  const itemsHtml = diagnostics
    .map(
      (d) =>
        `<li><strong>[${escapeHtmlText(d.code)}]</strong> ${escapeHtmlText(d.message)}${
          d.hint !== undefined ? `<div class="lr-err-hint">${escapeHtmlText(d.hint)}</div>` : ""
        }</li>`,
    )
    .join("");
  const css = [
    ":root{--color-background:#fff8f6;color:#1f2328;font-family:ui-sans-serif,system-ui,sans-serif}",
    "body{margin:0;padding:32px;background:var(--color-background)}",
    ".lr-err-shell{max-width:760px;margin:0 auto;padding:20px 24px;border-radius:12px;border:1px solid #fecdca;background:#ffffff;box-shadow:0 8px 24px rgba(180,35,24,.08)}",
    ".lr-err-shell h1{margin:0 0 12px;font-size:18px;color:#b42318}",
    ".lr-err-shell ul{margin:0;padding-left:20px;line-height:1.55}",
    ".lr-err-hint{margin-top:4px;color:#57606a;font-size:13px}",
  ].join("");
  return assembleSingleFileHtml({
    lang: uiLang,
    title: "lion-report · Gate Diagnostic",
    assetsProvenance: "",
    mergedCss: css,
    bodyInnerHtml: `<main class="lr-err-shell"><h1>lion-report preflight blocked</h1><ul>${itemsHtml}</ul></main>`,
    behaviorScriptsHtml: "",
    cspScriptHashes: [],
  });
}

async function assertExplicitFileExists(
  filePath: string | undefined,
  callerCwd: string,
): Promise<string | undefined> {
  if (filePath === undefined) return undefined;
  const abs = resolve(callerCwd, filePath);
  try {
    const st = await stat(abs);
    if (!st.isFile()) {
      throw new LionReportError({
        code: "input-unreadable",
        exitCode: 2,
        message: `Input path is not a regular file: ${abs}`,
        diagnostics: [
          {
            severity: "error",
            code: "input-unreadable",
            message: `Input path is not a regular file: ${abs}`,
            file: abs,
          },
        ],
      });
    }
    return abs;
  } catch (err) {
    if (err instanceof LionReportError) throw err;
    if (errnoStyleCode(err) === "ENOENT") {
      const message = `Input file not found: ${abs}`;
      throw new LionReportError({
        code: "input-not-found",
        exitCode: 2,
        message,
        diagnostics: [{ severity: "error", code: "input-not-found", message, file: abs }],
      });
    }
    throw new LionReportError({
      code: "input-unreadable",
      exitCode: 3,
      message: `Input file unreadable: ${abs}`,
    });
  }
}

function normalizePatchPayload(raw: unknown): DevWorkbenchStatePatch {
  if (typeof raw !== "object" || raw === null) return {};
  const obj = raw as Record<string, unknown>;
  const rawMode = obj["mode"];
  const rawSourceMode = obj["sourceMode"];
  const mode: "product" | "guide" | undefined =
    rawMode === "product" || rawMode === "guide"
      ? rawMode
      : rawSourceMode === "product"
        ? "product"
        : rawSourceMode === "showcase"
          ? "guide"
          : undefined;
  return {
    mode,
    theme: typeof obj["theme"] === "string" && obj["theme"].length > 0 ? obj["theme"] : undefined,
    template:
      typeof obj["template"] === "string" && obj["template"].length > 0
        ? obj["template"]
        : undefined,
    lang:
      typeof obj["lang"] === "string" && obj["lang"].length > 0
        ? canonicalizeBcp47(obj["lang"])
        : undefined,
  };
}

/**
 * First-class Vite 8 plugin (`lion-report/vite`) providing:
 * - Instant `< 5 ms` zero-reload `lr:css-update` HMR on theme/token/CSS edits
 * - Safe MDX Gate + Single-File Guard live diagnostics with automatic error recovery
 * - Shadow DOM `<lr-dev-workbench>` served through Vite's native Oxc TS/ESM pipeline
 * - Transactional Cordis 4 `config.plugins[]` hot-reload via `server.ssrLoadModule()`
 */
export async function createLionReportVitePlugin(
  options: LionReportVitePluginOptions = {},
): Promise<{
  readonly plugin: Plugin;
  readonly projectRoot: string;
  readonly toolbarEnabled: boolean;
  dispose(): Promise<void>;
}> {
  const callerCwd = process.cwd();
  const entryPath = await assertExplicitFileExists(options.entryPath, callerCwd);
  const altPath = await assertExplicitFileExists(options.altPath, callerCwd);
  const projectRoot = resolve(
    callerCwd,
    options.projectRoot ?? (entryPath !== undefined ? dirname(entryPath) : callerCwd),
  );
  const configPath =
    options.configPath === undefined ? undefined : resolve(callerCwd, options.configPath);
  const toolbarEnabled = options.noPlayground !== true;
  const uiLang = resolveUiLang({
    cliUiLang: options.uiLang,
    envUiLang: process.env["LION_REPORT_LANG"],
  });

  const ownsHost = options.pluginHost === undefined;
  const host =
    options.pluginHost ??
    new (await import("../cordis/plugin-host.ts")).CordisPluginHost({
      projectRoot,
      builtinAssetsDir: options.builtinAssetsDir,
      devMode: true,
      noPlayground: !toolbarEnabled,
    });

  const defaultEnhancer = createViteWorkbenchEnhancer();
  let tempShowcaseDir: string | undefined;

  let activeMode: "product" | "guide" = entryPath !== undefined ? "product" : "guide";
  let overrideTheme: string | undefined = options.theme;
  let overrideTemplate: string | undefined = options.template;
  let overrideLang: ReportLang | undefined = options.lang;

  let currentPureHtml = "";
  let previousSignature: string | undefined;
  let lastHadError = false;
  let activeHooks: PipelineHooks = {};
  let currentSnapshot: DevWorkbenchSnapshot = withLocalizedWorkbenchLabels({
    mode: activeMode,
    hasProductEntry: entryPath !== undefined,
    activeTheme: overrideTheme ?? "editorial",
    activeTemplate: overrideTemplate ?? "brief",
    activeLang: overrideLang ?? "en",
    uiLang,
    availableThemes: ["editorial", "technical"],
    availableTemplates: ["brief", "research"],
    availableLangs: ["en"],
    catalogPrompt: formatCatalogPrompt(createBuiltinCatalog()),
    catalogNames: createBuiltinCatalog()
      .list()
      .map((p) => p.name),
    diagnostics: [],
  });

  let activeServer: ViteDevServer | undefined;
  let debounceTimer: ReturnType<typeof setTimeout> | undefined;
  let isCompiling = false;
  let pendingRecompile = false;
  let pendingPluginReloadPaths = new Set<string>();
  let disposed = false;

  async function ensureGuideEntryPaths(
    mergedHooks: PipelineHooks,
    mergedAssets: readonly ResolvedAsset[],
    mergedPrimitives: readonly PrimitiveDefinition[],
  ): Promise<{ readonly primaryPath: string; readonly secondaryPath: string }> {
    const projectLionDir = join(projectRoot, ".lion-report");
    const existingZh = join(projectLionDir, GUIDE_ZH_FILENAME);
    const existingEn = join(projectLionDir, GUIDE_EN_FILENAME);

    if (existsSync(existingZh) || existsSync(existingEn)) {
      const synced = await syncProjectGuideIfPresent({
        projectRoot,
        builtinAssetsDir: options.builtinAssetsDir,
        configPath,
        pluginAssets: mergedAssets,
        pluginPrimitives: mergedPrimitives,
        hooks: mergedHooks,
        ignoreEngines: options.ignoreEngines,
        template: overrideTemplate,
        theme: overrideTheme,
      });
      const zh = synced?.guideZhPath ?? existingZh;
      const en = synced?.guideEnPath ?? existingEn;
      const preferEn = overrideLang !== undefined && !overrideLang.toLowerCase().startsWith("zh");
      return preferEn
        ? { primaryPath: en, secondaryPath: zh }
        : { primaryPath: zh, secondaryPath: en };
    }

    if (tempShowcaseDir === undefined) {
      tempShowcaseDir = await realpath(
        await mkdtemp(join(tmpdir(), `lion-report-cache-guide-${String(process.pid)}-`)),
      );
    }
    const bundle = await buildProjectShowcaseBundle({
      projectRoot,
      builtinAssetsDir: options.builtinAssetsDir,
      configPath,
      pluginAssets: mergedAssets,
      pluginPrimitives: mergedPrimitives,
      hooks: mergedHooks,
      ignoreEngines: options.ignoreEngines,
      template: overrideTemplate,
      theme: overrideTheme,
    });
    const materialized = await materializeShowcaseFiles(tempShowcaseDir, bundle);
    const preferEn = overrideLang !== undefined && !overrideLang.toLowerCase().startsWith("zh");
    return preferEn
      ? { primaryPath: materialized.guideEnPath, secondaryPath: materialized.guideZhPath }
      : { primaryPath: materialized.guideZhPath, secondaryPath: materialized.guideEnPath };
  }

  async function runCompileCycle(broadcast: boolean): Promise<DevWorkbenchSnapshot> {
    try {
      const { config } = await loadReportConfigWithMeta({
        explicitConfigPath: configPath,
        projectRoot,
        ignoreEngines: options.ignoreEngines,
      });
      await host.syncWithConfig(config);

      if (activeServer !== undefined) {
        const watchedPlugins = host.getWatchedPluginFiles();
        if (watchedPlugins.length > 0) {
          activeServer.watcher.add([...watchedPlugins]);
        }
      }

      const mergedHooks = mergePipelineHooks(host.getHooks(), options.hooks);
      activeHooks = mergedHooks;
      const mergedAssets: readonly ResolvedAsset[] = [
        ...host.getPluginAssets(),
        ...(options.pluginAssets ?? []),
      ];
      const mergedPrimitives: readonly PrimitiveDefinition[] = [
        ...host.getPluginPrimitives(),
        ...(options.pluginPrimitives ?? []),
      ];

      await syncProjectGuideIfPresent({
        projectRoot,
        builtinAssetsDir: options.builtinAssetsDir,
        configPath,
        pluginAssets: mergedAssets,
        pluginPrimitives: mergedPrimitives,
        hooks: mergedHooks,
        ignoreEngines: options.ignoreEngines,
      });

      let targetEntry: string;
      let targetAlt: string | undefined;
      if (activeMode === "guide" || entryPath === undefined) {
        const guidePaths = await ensureGuideEntryPaths(mergedHooks, mergedAssets, mergedPrimitives);
        targetEntry = guidePaths.primaryPath;
        targetAlt = guidePaths.secondaryPath;
      } else {
        targetEntry = entryPath;
        targetAlt = altPath;
        if (
          targetAlt !== undefined &&
          overrideLang !== undefined &&
          overrideLang !== options.lang
        ) {
          // If bilingual product pair is active and user selected the alt language, swap primary/alt panes cleanly
          const probe = await checkReport({
            entryPath: targetEntry,
            altPath: targetAlt,
            theme: overrideTheme,
            template: overrideTemplate,
            configPath,
            projectRoot,
            builtinAssetsDir: options.builtinAssetsDir,
            pluginAssets: mergedAssets,
            pluginPrimitives: mergedPrimitives,
            hooks: mergedHooks,
            ignoreEngines: options.ignoreEngines,
          });
          if (probe.altLang === overrideLang) {
            targetEntry = altPath ?? targetEntry;
            targetAlt = entryPath;
          }
        }
      }

      const checked = await checkReport({
        entryPath: targetEntry,
        altPath: targetAlt,
        lang: targetAlt === undefined ? overrideLang : undefined,
        theme: overrideTheme,
        template: overrideTemplate,
        configPath,
        projectRoot,
        builtinAssetsDir: options.builtinAssetsDir,
        pluginAssets: mergedAssets,
        pluginPrimitives: mergedPrimitives,
        hooks: mergedHooks,
        ignoreEngines: options.ignoreEngines,
      });

      const compiled = await compileCheckedReportToHtml(checked, mergedHooks);
      const guardDiagnostics = inspectSingleFileHtml(compiled.html);
      const allDiagnostics: readonly Diagnostic[] = [...compiled.diagnostics, ...guardDiagnostics];

      const availableThemes = [...checked.assetCatalog.themes.values()]
        .map((a) => a.shortName)
        .filter((v, idx, arr) => arr.indexOf(v) === idx)
        .sort();
      const availableTemplates = [...checked.assetCatalog.templates.values()]
        .map((a) => a.shortName)
        .filter((v, idx, arr) => arr.indexOf(v) === idx)
        .sort();
      const availableLangs =
        checked.altLang !== undefined ? [checked.lang, checked.altLang] : [checked.lang];
      const catalogNames = checked.catalog.list().map((def) => def.name);

      const nextSnapshot = withLocalizedWorkbenchLabels({
        mode: activeMode,
        hasProductEntry: entryPath !== undefined,
        activeTheme: checked.theme,
        activeTemplate: checked.template,
        activeLang: checked.lang,
        uiLang,
        availableThemes: availableThemes.length > 0 ? availableThemes : ["editorial", "technical"],
        availableTemplates:
          availableTemplates.length > 0 ? availableTemplates : ["brief", "research"],
        availableLangs,
        catalogPrompt: formatCatalogPrompt(checked.catalog),
        catalogNames,
        diagnostics: allDiagnostics,
      });
      currentSnapshot = nextSnapshot;

      const hasGuardErrors = guardDiagnostics.some((d) => d.severity === "error");
      if (hasGuardErrors) {
        lastHadError = true;
        if (currentPureHtml.length === 0) {
          currentPureHtml = buildFallbackErrorShellHtml(allDiagnostics, uiLang);
        }
        if (broadcast && activeServer !== undefined) {
          activeServer.ws.send({
            type: "custom",
            event: WORKBENCH_EVENT_SNAPSHOT,
            data: nextSnapshot,
          });
        }
        return nextSnapshot;
      }

      const nextSignature = computeBodyStructureSignature(compiled.html);
      const isCssOnlyChange =
        broadcast &&
        !lastHadError &&
        previousSignature !== undefined &&
        nextSignature === previousSignature;

      // Always keep in-memory `currentPureHtml` synced so subsequent `F5` reloads never serve stale CSS!
      currentPureHtml = compiled.html;
      previousSignature = nextSignature;
      lastHadError = false;

      if (broadcast && activeServer !== undefined) {
        if (isCssOnlyChange && toolbarEnabled) {
          activeServer.ws.send({
            type: "custom",
            event: WORKBENCH_EVENT_CSS_UPDATE,
            data: {
              css: extractInlineCssFromHtml(compiled.html),
              assetsProvenance: extractAssetsProvenanceFromHtml(compiled.html),
              snapshot: nextSnapshot,
            },
          });
          activeServer.ws.send({
            type: "custom",
            event: WORKBENCH_EVENT_SNAPSHOT,
            data: nextSnapshot,
          });
        } else {
          if (toolbarEnabled) {
            activeServer.ws.send({
              type: "custom",
              event: WORKBENCH_EVENT_SNAPSHOT,
              data: nextSnapshot,
            });
          }
          activeServer.ws.send({ type: "full-reload", path: "*" });
        }
      }

      return nextSnapshot;
    } catch (err) {
      const diagnostics: readonly Diagnostic[] =
        err instanceof LionReportError && err.diagnostics.length > 0
          ? err.diagnostics
          : [
              {
                severity: "error",
                code: err instanceof LionReportError ? err.code : "unexpected-error",
                message: err instanceof Error ? err.message : String(err),
                hint: err instanceof LionReportError ? err.hint : undefined,
              },
            ];

      // Refresh catalog metadata best-effort even when MDX body fails Gate so workbench stays accurate
      let fallbackThemes = currentSnapshot.availableThemes;
      let fallbackTemplates = currentSnapshot.availableTemplates;
      try {
        const cat = await resolveAssetCatalog({
          projectRoot,
          builtinAssetsDir: options.builtinAssetsDir,
          pluginAssetPacks: activeHooks.assetPacks,
          pluginAssets: [...host.getPluginAssets(), ...(options.pluginAssets ?? [])],
          ignoreEngines: true,
        });
        const th = [...cat.themes.values()].map((a) => a.shortName).sort();
        const tp = [...cat.templates.values()].map((a) => a.shortName).sort();
        if (th.length > 0) fallbackThemes = th;
        if (tp.length > 0) fallbackTemplates = tp;
      } catch {
        // Keep last known theme/template options if asset manifest itself is currently broken.
      }

      lastHadError = true;
      currentSnapshot = withLocalizedWorkbenchLabels({
        ...currentSnapshot,
        mode: activeMode,
        availableThemes: fallbackThemes,
        availableTemplates: fallbackTemplates,
        diagnostics,
      });

      if (currentPureHtml.length === 0) {
        currentPureHtml = buildFallbackErrorShellHtml(diagnostics, uiLang);
      }

      if (broadcast && activeServer !== undefined) {
        activeServer.ws.send({
          type: "custom",
          event: WORKBENCH_EVENT_SNAPSHOT,
          data: currentSnapshot,
        });
      }
      return currentSnapshot;
    }
  }

  async function drainRecompileQueue(): Promise<void> {
    if (isCompiling || disposed) return;
    isCompiling = true;
    try {
      while (pendingRecompile && !disposed) {
        pendingRecompile = false;
        const pluginPaths = [...pendingPluginReloadPaths];
        pendingPluginReloadPaths = new Set<string>();
        for (const pluginPath of pluginPaths) {
          try {
            await host.reloadLocalPlugin(pluginPath);
          } catch (err) {
            // Surface plugin reload error as workbench diagnostic without crashing dev loop
            const diag: Diagnostic = {
              severity: "error",
              code: err instanceof LionReportError ? err.code : "plugin-invalid",
              message: err instanceof Error ? err.message : String(err),
              file: pluginPath,
            };
            lastHadError = true;
            currentSnapshot = withLocalizedWorkbenchLabels({
              ...currentSnapshot,
              diagnostics: [diag],
            });
            activeServer?.ws.send({
              type: "custom",
              event: WORKBENCH_EVENT_SNAPSHOT,
              data: currentSnapshot,
            });
          }
        }
        await runCompileCycle(true);
      }
    } finally {
      isCompiling = false;
    }
  }

  function scheduleRecompile(changedPath?: string): void {
    if (disposed) return;
    if (changedPath !== undefined) {
      const abs = resolve(changedPath);
      const lionDir = join(projectRoot, ".lion-report");
      if (activeMode === "product" && isGeneratedShowcaseFile(abs, lionDir)) {
        return;
      }
      if (host.getWatchedPluginFiles().includes(abs)) {
        pendingPluginReloadPaths.add(abs);
      }
    }
    pendingRecompile = true;
    if (debounceTimer !== undefined) {
      clearTimeout(debounceTimer);
    }
    debounceTimer = setTimeout(() => {
      debounceTimer = undefined;
      void drainRecompileQueue();
    }, 45);
  }

  async function disposeResources(): Promise<void> {
    if (disposed) return;
    disposed = true;
    if (debounceTimer !== undefined) {
      clearTimeout(debounceTimer);
      debounceTimer = undefined;
    }
    if (ownsHost) {
      await host.dispose();
    } else {
      host.setModuleLoader(undefined);
    }
    if (tempShowcaseDir !== undefined) {
      const dirToClean = tempShowcaseDir;
      tempShowcaseDir = undefined;
      await rm(dirToClean, { recursive: true, force: true });
    }
  }

  const plugin: Plugin = {
    name: "lion-report:vite",

    config(userConfig) {
      const existingAllow = userConfig.server?.fs?.allow ?? [];
      const allowSet = new Set<string>([
        ...existingAllow,
        PACKAGE_ROOT,
        projectRoot,
        ...(entryPath !== undefined ? [dirname(entryPath)] : []),
        ...(altPath !== undefined ? [dirname(altPath)] : []),
      ]);
      return {
        appType: "custom",
        server: {
          watch: {
            useFsEvents: false,
          },
          fs: {
            allow: [...allowSet],
          },
        },
      };
    },

    resolveId(id) {
      const cleanId = id.split("?")[0];
      if (cleanId === WORKBENCH_CLIENT_PUBLIC_PATH) {
        return WORKBENCH_CLIENT_DISK_PATH;
      }
      return undefined;
    },

    transformIndexHtml: {
      order: "post",
      handler(html) {
        if (!toolbarEnabled) {
          // Even without workbench UI, widen dev CSP solely so Vite's `/@vite/client` HMR script connects cleanly
          const enhancer = createViteWorkbenchEnhancer();
          const widened = enhancer.transformHtml(html, currentSnapshot);
          return widened
            .replace(/<lr-dev-workbench[\s\S]*?<\/lr-dev-workbench>/i, "")
            .replace(
              new RegExp(
                `<script\\s+type="module"\\s+src="${WORKBENCH_CLIENT_PUBLIC_PATH}"></script>`,
                "i",
              ),
              "",
            );
        }
        const enhancer = activeHooks.devServerEnhancer ?? defaultEnhancer;
        return enhancer.transformHtml(html, currentSnapshot);
      },
    },

    async configureServer(server) {
      activeServer = server;

      host.setModuleLoader(async (target, loaderOptions) => {
        if (loaderOptions?.isReload === true) {
          server.moduleGraph.onFileChange(target);
          const modNode = server.moduleGraph.getModuleById(target);
          if (modNode !== undefined) {
            server.moduleGraph.invalidateModule(modNode);
          }
        }
        return (await server.ssrLoadModule(target)) as Record<string, unknown>;
      });

      await runCompileCycle(false);

      const watchTargets = new Set<string>([
        projectRoot,
        join(projectRoot, ".lion-report"),
        ...host.getWatchedPluginFiles(),
      ]);
      if (entryPath !== undefined) {
        watchTargets.add(entryPath);
        watchTargets.add(dirname(entryPath));
      }
      if (altPath !== undefined) {
        watchTargets.add(altPath);
        watchTargets.add(dirname(altPath));
      }
      if (configPath !== undefined) {
        watchTargets.add(configPath);
      }
      const lionDir = join(projectRoot, ".lion-report");
      server.watcher.add([...watchTargets]);

      const onFsEvent = (filePath: string): void => {
        scheduleRecompile(filePath);
      };
      server.watcher.on("change", onFsEvent);
      server.watcher.on("add", onFsEvent);
      server.watcher.on("unlink", onFsEvent);
      server.watcher.on("addDir", (addedDir: string) => {
        const absDir = resolve(addedDir);
        if (absDir === lionDir || absDir.startsWith(lionDir + sep)) {
          server.watcher.add([absDir]);
          scheduleRecompile(absDir);
        }
      });

      await new Promise<void>((resolveReady) => {
        const timer = setTimeout(resolveReady, 120);
        server.watcher.once("ready", () => {
          clearTimeout(timer);
          resolveReady();
        });
      });

      server.ws.on(WORKBENCH_EVENT_PATCH_STATE, (rawData: unknown) => {
        const patch = normalizePatchPayload(rawData);
        if (patch.mode === "guide") {
          activeMode = "guide";
        } else if (patch.mode === "product" && entryPath !== undefined) {
          activeMode = "product";
        }
        if (patch.theme !== undefined) {
          overrideTheme = patch.theme;
        }
        if (patch.template !== undefined) {
          overrideTemplate = patch.template;
        }
        if (patch.lang !== undefined) {
          overrideLang = patch.lang;
        }
        pendingRecompile = true;
        void drainRecompileQueue();
      });

      server.httpServer?.once("close", () => {
        void disposeResources();
      });

      return () => {
        server.middlewares.use((req, res, next) => {
          const method = req.method ?? "GET";
          const pathname = (req.url ?? "/").split("?")[0] ?? "/";
          if (
            (method !== "GET" && method !== "HEAD") ||
            (pathname !== "/" && pathname !== "/index.html")
          ) {
            next();
            return;
          }

          void server
            .transformIndexHtml(req.url ?? "/", currentPureHtml)
            .then((transformed) => {
              const body = Buffer.from(transformed, "utf8");
              res.statusCode = 200;
              res.setHeader("content-type", "text/html; charset=utf-8");
              res.setHeader("cache-control", "no-store");
              res.setHeader("content-length", String(body.byteLength));
              if (method === "HEAD") {
                res.end();
              } else {
                res.end(body);
              }
            })
            .catch((err: unknown) => {
              next(err);
            });
        });
      };
    },
  };

  return {
    plugin,
    projectRoot,
    toolbarEnabled,
    dispose: disposeResources,
  };
}

/**
 * Synchronous/Promise-returning Vite plugin factory for `vite.config.ts` consumers:
 * `import { lionReport } from "lion-report/vite";`
 */
export async function lionReport(options: LionReportVitePluginOptions = {}): Promise<Plugin> {
  const created = await createLionReportVitePlugin(options);
  return created.plugin;
}
