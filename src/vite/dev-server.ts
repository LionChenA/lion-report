import type { AddressInfo } from "node:net";
import { createServer } from "vite";
import { createLionReportVitePlugin } from "./plugin.ts";
import type { LionReportVitePluginOptions } from "./plugin.ts";

export interface StartDevServerOptions extends LionReportVitePluginOptions {
  readonly port?: number | undefined;
  readonly host?: string | undefined;
}

export interface DevServerHandle {
  readonly url: string;
  readonly port: number;
  readonly workbenchEnabled: boolean;
  stop(): Promise<void>;
}

/**
 * Starts the Vite 8 HMR development server for `lion-report dev` and programmatic preview callers.
 */
export async function startDevServer(
  options: StartDevServerOptions = {},
): Promise<DevServerHandle> {
  const created = await createLionReportVitePlugin(options);
  const host = options.host ?? "127.0.0.1";
  const requestedPort = options.port ?? 0;

  let server;
  try {
    server = await createServer({
      configFile: false,
      root: created.projectRoot,
      logLevel: "silent",
      clearScreen: false,
      optimizeDeps: {
        noDiscovery: true,
      },
      server: {
        host,
        port: requestedPort,
        strictPort: requestedPort !== 0,
      },
      plugins: [created.plugin],
    });
    await server.listen();
  } catch (err) {
    await created.dispose();
    throw err;
  }

  const addr = server.httpServer?.address() as AddressInfo | string | null | undefined;
  const actualPort = typeof addr === "object" && addr !== null ? addr.port : requestedPort;
  const urlHost = host === "0.0.0.0" || host === "::" ? "127.0.0.1" : host;
  const url = `http://${urlHost}:${String(actualPort)}/`;

  let stopped = false;
  return {
    url,
    port: actualPort,
    workbenchEnabled: created.workbenchEnabled,
    async stop(): Promise<void> {
      if (stopped) return;
      stopped = true;
      await server.close();
      await created.dispose();
    },
  };
}
