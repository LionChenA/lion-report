import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
import { dev } from "astro";
import mdxIntegration from "@astrojs/mdx";
import { LionReportError } from "../errors.ts";
import { checkReport } from "./preflight.ts";
import type { CheckReportOptions } from "./preflight.ts";
import { ASTRO_HOST_ROOT, toVirtualState } from "./build-report.ts";
import {
  COMPONENTS_MODULE_ID,
  CONTEXT_MODULE_ID,
  createVirtualReportPlugin,
} from "./virtual-mdx-plugin.ts";
import type { VirtualDocState } from "./virtual-mdx-plugin.ts";
import { createHeadingIdHastPlugin } from "./mdx-preprocess.ts";
import { loadSatteriFactory } from "./satteri.ts";
import { KITCHEN_SINK_MDX, KITCHEN_SINK_SVG } from "./kitchen-sink.ts";
import { applyStatePatch, playgroundHtml } from "./playground-shell.ts";
import type { PlaygroundSnapshot } from "./playground-shell.ts";

export interface StartDevServerOptions extends Omit<CheckReportOptions, "entryPath"> {
  readonly entryPath?: string | undefined;
  readonly port?: number | undefined;
  readonly noPlayground?: boolean | undefined;
}

export interface DevServerHandle {
  readonly port: number;
  readonly url: string;
  readonly playgroundUrl: string;
  stop(): Promise<void>;
}

interface PlaygroundRequest {
  readonly url?: string | undefined;
  readonly method?: string | undefined;
  on(event: string, cb: (chunk?: unknown) => void): void;
}

interface PlaygroundResponse {
  writeHead(status: number, headers: Record<string, string>): unknown;
  end(body?: string): unknown;
}

interface ViteDevShell {
  middlewares: {
    use(fn: (req: PlaygroundRequest, res: PlaygroundResponse, next: () => void) => void): void;
  };
  moduleGraph: {
    getModuleById(id: string): unknown;
    invalidateModule(mod: unknown): unknown;
  };
  watcher: { on(event: string, cb: (path: string) => void): void };
  ws: { send(payload: unknown): void };
}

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
  let devWorkspace: string | undefined;
  let entryPath = options.entryPath;
  if (entryPath === undefined) {
    devWorkspace = await mkdtemp(join(tmpdir(), "lion-report-dev-"));
    await writeFile(join(devWorkspace, "kitchen-sink.mdx"), KITCHEN_SINK_MDX);
    await writeFile(join(devWorkspace, "sample.svg"), KITCHEN_SINK_SVG);
    entryPath = join(devWorkspace, "kitchen-sink.mdx");
  }
  const resolvedEntry = entryPath;
  const workDir = devWorkspace ?? (await mkdtemp(join(tmpdir(), "lion-report-devwork-")));
  const snapshot: PlaygroundSnapshot = {
    state: {
      theme: options.theme,
      template: options.template,
      lang: options.lang ?? "zh",
      mode: "auto",
      viewport: 1280,
    },
    themes: [],
    templates: [],
    catalogNames: [],
    diagnostics: [],
  };
  let themeDesignPath: string | undefined;
  let currentVirtual: VirtualDocState;

  async function refresh(): Promise<VirtualDocState> {
    const result = await checkReport({
      ...options,
      entryPath: resolvedEntry,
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
    themeDesignPath = result.themeAsset?.entryPath;
    snapshot.state.theme ??= result.theme;
    snapshot.state.template ??= result.template;
    snapshot.themes = [
      ...new Set(["editorial", "technical", ...result.assetCatalog.themes.keys()]),
    ];
    snapshot.templates = [...result.assetCatalog.templates.keys()];
    snapshot.catalogNames = result.catalog.list().map((def) => def.name);
    snapshot.diagnostics = [...result.diagnostics];
    return toVirtualState(result, workDir);
  }

  currentVirtual = await refresh();
  const watchedPrefix = join(resolve(options.projectRoot ?? process.cwd()), ".lion-report");

  async function invalidateVirtualModules(shell: ViteDevShell): Promise<void> {
    for (const id of [
      CONTEXT_MODULE_ID,
      COMPONENTS_MODULE_ID,
      currentVirtual.primaryAbs,
      currentVirtual.altAbs,
    ]) {
      const mod = shell.moduleGraph.getModuleById(id);
      if (mod !== undefined && mod !== null) await shell.moduleGraph.invalidateModule(mod);
    }
    shell.ws.send({ type: "full-reload" });
  }

  async function handlePlaygroundRequest(
    req: PlaygroundRequest,
    res: PlaygroundResponse,
    next: () => void,
    shell: ViteDevShell,
  ): Promise<void> {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (!url.pathname.startsWith("/__playground")) return next();
    if (url.pathname === "/__playground" && req.method === "GET") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(playgroundHtml(snapshot));
      return;
    }
    if (url.pathname === "/__playground/api/state" && req.method === "GET") {
      res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: true, ...snapshot }));
      return;
    }
    if (url.pathname === "/__playground/api/state" && req.method === "POST") {
      let body = "";
      req.on("data", (chunk) => {
        body += Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk ?? "");
      });
      req.on("end", () => {
        void (async () => {
          try {
            applyStatePatch(snapshot.state, JSON.parse(body));
            currentVirtual = await refresh();
            await invalidateVirtualModules(shell);
            res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
            res.end(
              JSON.stringify({
                ok: true,
                state: snapshot.state,
                diagnostics: snapshot.diagnostics,
              }),
            );
          } catch (error) {
            res.writeHead(400, { "content-type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, message: String(error) }));
          }
        })();
      });
      return;
    }
    next();
  }

  async function handleWatchChange(path: string, shell: ViteDevShell): Promise<void> {
    if (
      path !== resolvedEntry &&
      path !== options.altPath &&
      path !== themeDesignPath &&
      !path.startsWith(watchedPrefix + sep)
    ) {
      return;
    }
    try {
      currentVirtual = await refresh();
    } catch (error) {
      snapshot.diagnostics =
        error instanceof LionReportError && error.diagnostics.length > 0
          ? [...error.diagnostics]
          : [{ severity: "error", code: "dev-refresh-failed", message: String(error) }];
    }
    await invalidateVirtualModules(shell);
  }

  const playgroundPlugin =
    options.noPlayground === true
      ? []
      : [
          {
            name: "lion-report-playground",
            configureServer(shell: ViteDevShell): void {
              shell.middlewares.use((req, res, next) => {
                void handlePlaygroundRequest(req, res, next, shell);
              });
              shell.watcher.on("change", (path) => void handleWatchChange(path, shell));
            },
          },
        ];

  const satteri = await loadSatteriFactory();
  const server = await runAstroDevWithoutVitestMiddlewareSkip(() =>
    dev({
      root: ASTRO_HOST_ROOT,
      cacheDir: join(workDir, "astro-cache"),
      output: "static",
      logLevel: "error",
      integrations: [mdxIntegration()],
      markdown: {
        processor: satteri({
          hastPlugins: [createHeadingIdHastPlugin({ bilingual: options.altPath !== undefined })],
        }),
      },
      build: { inlineStylesheets: "always" },
      vite: {
        cacheDir: join(workDir, "vite-cache"),
        plugins: [createVirtualReportPlugin(() => currentVirtual), ...playgroundPlugin],
      },
      server: { port: options.port ?? 0, host: "127.0.0.1" },
    }),
  );

  const port = server.address.port;
  return {
    port,
    url: `http://127.0.0.1:${port}/`,
    playgroundUrl: `http://127.0.0.1:${port}/__playground`,
    async stop(): Promise<void> {
      await server.stop();
      await rm(devWorkspace ?? workDir, { recursive: true, force: true });
    },
  };
}
