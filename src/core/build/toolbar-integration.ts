import type { AstroIntegration } from "astro";
import {
  TOOLBAR_APP_ID,
  TOOLBAR_EVENT_PATCH,
  TOOLBAR_EVENT_REQUEST,
  TOOLBAR_EVENT_SNAPSHOT,
} from "./toolbar-state.ts";
import type { WorkbenchSnapshot } from "./toolbar-state.ts";

type ServerSetupContext = Parameters<
  NonNullable<AstroIntegration["hooks"]["astro:server:setup"]>
>[0];

export type ViteWatcherShell = ServerSetupContext["server"];
export type ToolbarTransport = ServerSetupContext["toolbar"];

export interface DevWorkbenchController {
  readonly enableToolbarApp: boolean;
  getSnapshot(): WorkbenchSnapshot;
  getWatchedPaths(): readonly string[];
  shouldWatchAddedDir(dirPath: string): boolean;
  onPatchState(
    patch: Record<string, unknown>,
    shell: ViteWatcherShell,
    toolbar: ToolbarTransport,
  ): Promise<void>;
  onFileEvent(filePath: string, shell: ViteWatcherShell, toolbar: ToolbarTransport): Promise<void>;
}

export interface DevIntegrationHandle {
  readonly integration: AstroIntegration;
  dispose(): Promise<void>;
}

const LION_REPORT_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h11l5 5v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z"/><path d="M14 4v6h6"/><path d="M8 13h8"/><path d="M8 17h5"/></svg>`;

export async function invalidateAndBroadcastReload(
  shell: ViteWatcherShell,
  moduleIds: readonly string[],
): Promise<void> {
  for (const id of moduleIds) {
    const mod = shell.moduleGraph.getModuleById(id);
    if (mod !== undefined && mod !== null) shell.moduleGraph.invalidateModule(mod);
    for (const env of Object.values(shell.environments)) {
      const envMod = env?.moduleGraph?.getModuleById(id);
      if (envMod !== undefined && envMod !== null) env.moduleGraph.invalidateModule(envMod);
    }
  }
  shell.ws.send({ type: "full-reload" });
}

export function createLionReportDevIntegration(
  controller: DevWorkbenchController,
): DevIntegrationHandle {
  let disposed = false;
  let pendingTimer: ReturnType<typeof setTimeout> | undefined;
  let pendingPaths = new Set<string>();
  let queue: Promise<void> = Promise.resolve();

  const enqueue = (job: () => Promise<void>): void => {
    if (disposed) return;
    queue = queue.then(async () => {
      if (!disposed) await job();
    });
  };

  const integration: AstroIntegration = {
    name: "lion-report-dev-workbench",
    hooks: {
      "astro:config:setup"({ command, addDevToolbarApp }) {
        if (command === "dev" && controller.enableToolbarApp) {
          addDevToolbarApp({
            id: TOOLBAR_APP_ID,
            name: "Lion Report",
            icon: LION_REPORT_ICON,
            entrypoint: "/src/toolbar-app.js",
          });
        }
      },
      "astro:server:setup"({ server, toolbar }) {
        if (controller.enableToolbarApp) {
          toolbar.onAppInitialized(TOOLBAR_APP_ID, () => {
            if (!disposed) toolbar.send(TOOLBAR_EVENT_SNAPSHOT, controller.getSnapshot());
          });
          toolbar.on(TOOLBAR_EVENT_REQUEST, () => {
            if (!disposed) toolbar.send(TOOLBAR_EVENT_SNAPSHOT, controller.getSnapshot());
          });
          toolbar.on<Record<string, unknown>>(TOOLBAR_EVENT_PATCH, (patch) => {
            if (patch && typeof patch === "object") {
              enqueue(() => controller.onPatchState(patch, server, toolbar));
            }
          });
        }

        const watched = controller.getWatchedPaths();
        if (watched.length > 0) server.watcher.add([...watched]);

        const scheduleFileRefresh = (changedPath: string): void => {
          if (disposed) return;
          pendingPaths.add(changedPath);
          if (pendingTimer !== undefined) clearTimeout(pendingTimer);
          pendingTimer = setTimeout(() => {
            const batch = [...pendingPaths];
            pendingPaths = new Set<string>();
            pendingTimer = undefined;
            enqueue(async () => {
              for (const item of batch) {
                if (disposed) break;
                await controller.onFileEvent(item, server, toolbar);
              }
            });
          }, 40);
        };

        for (const evt of ["change", "add", "unlink"] as const) {
          server.watcher.on(evt, scheduleFileRefresh);
        }
        server.watcher.on("addDir", (addedDir) => {
          if (!disposed && controller.shouldWatchAddedDir(addedDir)) {
            server.watcher.add([addedDir]);
            scheduleFileRefresh(addedDir);
          }
        });
      },
    },
  };

  return {
    integration,
    async dispose(): Promise<void> {
      disposed = true;
      if (pendingTimer !== undefined) {
        clearTimeout(pendingTimer);
        pendingTimer = undefined;
      }
      pendingPaths.clear();
      await queue;
    },
  };
}
