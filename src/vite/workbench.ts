import { loadLocaleDictionary } from "../core/i18n/index.ts";
import type { DevServerEnhancer, DevWorkbenchSnapshot } from "../core/plugins/types.ts";
import { buildMandatoryCspPolicy } from "../core/render/html-document.ts";

export const WORKBENCH_EVENT_SNAPSHOT = "lr:snapshot";
export const WORKBENCH_EVENT_CSS_UPDATE = "lr:css-update";
export const WORKBENCH_EVENT_PATCH_STATE = "lr:patch-state";
export const WORKBENCH_CLIENT_PUBLIC_PATH = "/@lr/workbench-client";

export interface WorkbenchCssUpdatePayload {
  readonly css: string;
  readonly assetsProvenance: string;
  readonly snapshot: DevWorkbenchSnapshot;
}

const WORKBENCH_LABEL_KEYS = [
  "workbench.title",
  "workbench.modeProduct",
  "workbench.modeGuide",
  "workbench.theme",
  "workbench.template",
  "workbench.lang",
  "workbench.appearance",
  "workbench.catalog",
  "workbench.diagnostics",
  "workbench.healthy",
  "theme.auto",
  "theme.light",
  "theme.dark",
] as const;

export function withLocalizedWorkbenchLabels(snapshot: DevWorkbenchSnapshot): DevWorkbenchSnapshot {
  if (snapshot.labels !== undefined) {
    return snapshot;
  }
  const dict = loadLocaleDictionary(snapshot.uiLang || "en");
  const labels: Record<string, string> = {};
  for (const key of WORKBENCH_LABEL_KEYS) {
    const val = dict[key];
    if (val !== undefined) {
      labels[key] = val;
    }
  }
  return { ...snapshot, labels };
}

function escapeHtmlAttr(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * Vite 8 Dev Workbench HTML enhancer (`Core-Shell 1A` boundary):
 * - Mounted in `dev` mode (`noPlayground !== true`), either directly via `lionReportVitePlugin`
 *   or via `devWorkbenchPlugin` (`ctx.use()`).
 * - Never mounted during `buildReport()`, ensuring production single-file HTML keeps strict
 *   `connect-src 'none'` and SHA-256 `script-src` hashes with zero dev code.
 */
export function createViteWorkbenchEnhancer(): DevServerEnhancer {
  return {
    id: "lion-report:dev-workbench",

    handleRequest(): boolean {
      // Vite 8 serves `/@lr/workbench-client` via `resolveId` and handles HMR + RPC over its native WebSocket.
      return false;
    },

    transformHtml(pureHtml: string, snapshot: DevWorkbenchSnapshot): string {
      const localizedSnapshot = withLocalizedWorkbenchLabels(snapshot);
      // Widen ONLY the dev HTTP response `<meta>` CSP to permit Vite's `/@vite/client` + `/@lr/workbench-client`
      // module scripts (`script-src 'self' 'unsafe-inline'`) and Vite's HMR WebSocket (`connect-src 'self' ws: wss:`).
      const cspMetaRe = /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"\s*\/?>/i;
      const devCsp = buildMandatoryCspPolicy({
        scriptHashes: [],
        scriptSrcOverride: "'self' 'unsafe-inline'",
        connectSrc: "'self' ws: wss:",
      });

      const withDevCsp = cspMetaRe.test(pureHtml)
        ? pureHtml.replace(
            cspMetaRe,
            `<meta http-equiv="Content-Security-Policy" content="${escapeHtmlAttr(devCsp)}">`,
          )
        : pureHtml;

      const snapshotAttr = escapeHtmlAttr(JSON.stringify(localizedSnapshot));
      const injection = `<lr-dev-workbench data-lr-snapshot="${snapshotAttr}"></lr-dev-workbench><script type="module" src="${WORKBENCH_CLIENT_PUBLIC_PATH}"></script>`;

      const bodyCloseIdx = withDevCsp.lastIndexOf("</body>");
      if (bodyCloseIdx < 0) {
        return `${withDevCsp}${injection}`;
      }
      return `${withDevCsp.slice(0, bodyCloseIdx)}${injection}${withDevCsp.slice(bodyCloseIdx)}`;
    },

    broadcastReload(): void {
      // Handled directly by `server.ws.send()` inside `lionReportVitePlugin`.
    },

    dispose(): void {
      // Lifecycle tied to Vite dev server WebSocket.
    },
  };
}

export const createDevWorkbenchEnhancer = createViteWorkbenchEnhancer;
