import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
import { dev } from "astro";
import mdxIntegration from "@astrojs/mdx";
import { LionReportError } from "../errors.ts";
import {
  buildProjectShowcaseBundle,
  isGeneratedShowcaseFile,
  materializeShowcaseFiles,
  syncProjectGuideIfPresent,
} from "../showcase/index.ts";
import { checkReport, type CheckReportOptions } from "./preflight.ts";
import { ASTRO_HOST_ROOT, toVirtualState } from "./build-report.ts";
import {
  COMPONENTS_MODULE_ID,
  CONTEXT_MODULE_ID,
  createVirtualReportPlugin,
  type VirtualDocState,
} from "./virtual-mdx-plugin.ts";
import { createHeadingIdHastPlugin } from "./mdx-preprocess.ts";
import { loadSatteriFactory } from "./satteri.ts";
import {
  createLionReportDevIntegration,
  invalidateAndBroadcastReload,
  type ToolbarTransport,
  type ViteWatcherShell,
} from "./toolbar-integration.ts";
import {
  TOOLBAR_EVENT_SNAPSHOT,
  applyWorkbenchStatePatch,
  toCatalogToolbarEntries,
  type WorkbenchSnapshot,
} from "./toolbar-state.ts";

export interface StartDevServerOptions extends Omit<CheckReportOptions, "entryPath"> {
  readonly entryPath?: string | undefined;
  readonly port?: number | undefined;
  readonly noPlayground?: boolean | undefined;
}

export interface DevServerHandle {
  readonly port: number;
  readonly url: string;
  readonly toolbarEnabled: boolean;
  stop(): Promise<void>;
}

const MEDIA_EXT_SET = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"]);

async function runAstroDevWithoutVitestMiddlewareSkip<T>(run: () => Promise<T>): Promise<T> {
  const previousVitestEnv = process.env["VITEST"];
  delete process.env["VITEST"];
  try {
    return await run();
  } finally {
    if (previousVitestEnv !== undefined) process.env["VITEST"] = previousVitestEnv;
  }
}

export async function startDevServer(
  options: StartDevServerOptions = {},
): Promise<DevServerHandle> {
  const projectRoot = resolve(options.projectRoot ?? process.cwd());
  const lionReportDir = join(projectRoot, ".lion-report");
  const resolvedProductEntry =
    options.entryPath === undefined ? undefined : resolve(options.entryPath);
  const resolvedProductAlt = options.altPath === undefined ? undefined : resolve(options.altPath);
  const resolvedConfigPath =
    options.configPath === undefined ? undefined : resolve(options.configPath);
  const toolbarEnabled = options.noPlayground !== true;

  const workDir = await mkdtemp(join(tmpdir(), "lion-report-devwork-"));
  const showcaseDir = join(workDir, "showcase");

  const snapshot: WorkbenchSnapshot = {
    state: {
      sourceMode: resolvedProductEntry !== undefined ? "product" : "showcase",
      hasProductEntry: resolvedProductEntry !== undefined,
      productLabel: resolvedProductEntry === undefined ? undefined : basename(resolvedProductEntry),
      theme: options.theme,
      template: options.template,
      lang: options.lang === "en" ? "en" : "zh",
      bilingual: resolvedProductEntry === undefined || resolvedProductAlt !== undefined,
      mode: "auto",
    },
    themes: [],
    templates: [],
    catalogEntries: [],
    diagnostics: [],
  };

  const assetOptions = () => ({
    projectRoot,
    userConfigDir: options.userConfigDir,
    builtinAssetsDir: options.builtinAssetsDir,
    configPath: resolvedConfigPath,
    pluginAssets: options.pluginAssets,
    pluginPrimitives: options.pluginPrimitives,
    template: snapshot.state.template ?? options.template,
    theme: snapshot.state.theme ?? options.theme,
  });

  let themeDesignPath: string | undefined;
  let currentVirtual: VirtualDocState;

  async function refresh(): Promise<VirtualDocState> {
    const bundle = await buildProjectShowcaseBundle(assetOptions());
    const { guideZhPath, guideEnPath } = await materializeShowcaseFiles(showcaseDir, bundle);
    const useShowcase =
      snapshot.state.sourceMode === "showcase" || resolvedProductEntry === undefined;
    const enFirst = useShowcase && snapshot.state.lang === "en";
    const entryPath = useShowcase ? (enFirst ? guideEnPath : guideZhPath) : resolvedProductEntry;
    const altPath = useShowcase ? (enFirst ? guideZhPath : guideEnPath) : resolvedProductAlt;
    const result = await checkReport({
      ...options,
      projectRoot,
      configPath: resolvedConfigPath,
      entryPath,
      altPath,
      theme: snapshot.state.theme,
      template: snapshot.state.template,
      lang: snapshot.state.lang,
    });
    result.mediaTracker.usedTotalBytes = 0;
    await mkdir(workDir, { recursive: true });
    await writeFile(join(workDir, "primary.mdx"), result.primary.source);
    await writeFile(
      join(workDir, "alt.mdx"),
      result.alt?.source ?? "Alternative document placeholder.\n",
    );
    themeDesignPath =
      result.themeAsset === undefined
        ? undefined
        : (result.themeAsset.directDesignMdPath ?? join(result.themeAsset.dirPath, "DESIGN.md"));
    snapshot.state.theme ??= result.theme;
    snapshot.state.template ??= result.template;
    snapshot.state.bilingual = result.context.bilingual;
    snapshot.themes = [
      ...new Set(["editorial", "technical", ...result.assetCatalog.themes.keys()]),
    ];
    snapshot.templates = [...result.assetCatalog.templates.keys()];
    snapshot.catalogEntries = toCatalogToolbarEntries(result.catalog.list());
    snapshot.diagnostics = [...result.diagnostics];
    return toVirtualState(result, workDir);
  }

  await syncProjectGuideIfPresent(assetOptions());
  currentVirtual = await refresh();

  async function applyRefresh(
    code: string,
    shell: ViteWatcherShell,
    toolbar: ToolbarTransport,
    extraPath?: string | undefined,
  ): Promise<void> {
    try {
      currentVirtual = await refresh();
      if (toolbarEnabled) toolbar.send(TOOLBAR_EVENT_SNAPSHOT, snapshot);
      const ids = [
        CONTEXT_MODULE_ID,
        COMPONENTS_MODULE_ID,
        currentVirtual.primaryAbs,
        currentVirtual.altAbs,
      ];
      if (extraPath !== undefined) ids.push(extraPath);
      await invalidateAndBroadcastReload(shell, ids);
    } catch (error) {
      snapshot.diagnostics =
        error instanceof LionReportError && error.diagnostics.length > 0
          ? [...error.diagnostics]
          : [{ severity: "error", code, message: String(error) }];
      if (toolbarEnabled) toolbar.send(TOOLBAR_EVENT_SNAPSHOT, snapshot);
    }
  }

  function isRelevantWatchedFile(changedPath: string): boolean {
    const abs = resolve(changedPath);
    if (isGeneratedShowcaseFile(abs, lionReportDir)) return false;
    if (abs === resolvedProductEntry || abs === resolvedProductAlt) return true;
    if (abs === resolvedConfigPath || abs === themeDesignPath) return true;
    if (abs === lionReportDir || abs.startsWith(lionReportDir + sep)) return true;
    if (!MEDIA_EXT_SET.has(extname(abs).toLowerCase())) return false;
    const dir = dirname(abs);
    if (resolvedProductEntry !== undefined && dir === dirname(resolvedProductEntry)) return true;
    return resolvedProductAlt !== undefined && dir === dirname(resolvedProductAlt);
  }

  const devIntegration = createLionReportDevIntegration({
    enableToolbarApp: toolbarEnabled,
    getSnapshot: () => snapshot,
    getWatchedPaths(): readonly string[] {
      const paths = new Set<string>([lionReportDir]);
      for (const entry of [resolvedProductEntry, resolvedProductAlt]) {
        if (entry !== undefined) {
          paths.add(entry);
          paths.add(dirname(entry));
        }
      }
      if (resolvedConfigPath !== undefined) paths.add(resolvedConfigPath);
      if (themeDesignPath !== undefined) paths.add(themeDesignPath);
      return [...paths];
    },
    shouldWatchAddedDir(dirPath: string): boolean {
      const abs = resolve(dirPath);
      return abs !== lionReportDir && abs.startsWith(lionReportDir + sep);
    },
    async onPatchState(patch, shell, toolbar): Promise<void> {
      if (applyWorkbenchStatePatch(snapshot.state, patch)) {
        await applyRefresh("dev-state-error", shell, toolbar);
      } else if (toolbarEnabled) {
        toolbar.send(TOOLBAR_EVENT_SNAPSHOT, snapshot);
      }
    },
    async onFileEvent(filePath, shell, toolbar): Promise<void> {
      if (!isRelevantWatchedFile(filePath)) return;
      const abs = resolve(filePath);
      if (
        abs === lionReportDir ||
        abs.startsWith(lionReportDir + sep) ||
        abs === resolvedConfigPath
      ) {
        await syncProjectGuideIfPresent(assetOptions());
      }
      await applyRefresh("dev-refresh-failed", shell, toolbar, abs);
    },
  });

  const satteri = await loadSatteriFactory();
  const server = await runAstroDevWithoutVitestMiddlewareSkip(() =>
    dev({
      root: ASTRO_HOST_ROOT,
      cacheDir: join(workDir, "astro-cache"),
      output: "static",
      logLevel: "error",
      devToolbar: { enabled: toolbarEnabled },
      integrations: [mdxIntegration(), devIntegration.integration],
      markdown: {
        processor: satteri({
          hastPlugins: [createHeadingIdHastPlugin({ bilingual: () => snapshot.state.bilingual })],
        }),
      },
      build: { inlineStylesheets: "always" },
      vite: {
        cacheDir: join(workDir, "vite-cache"),
        plugins: [createVirtualReportPlugin(() => currentVirtual)],
        server: { hmr: true },
      },
      server: { port: options.port ?? 0, host: "127.0.0.1" },
    }),
  );

  const port = server.address.port;
  return {
    port,
    url: `http://127.0.0.1:${port}/`,
    toolbarEnabled,
    async stop(): Promise<void> {
      await devIntegration.dispose();
      await server.stop();
      await rm(workDir, { recursive: true, force: true });
    },
  };
}
