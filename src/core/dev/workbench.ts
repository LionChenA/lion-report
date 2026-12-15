import type { IncomingMessage, ServerResponse } from "node:http";
import { loadLocaleDictionary } from "../i18n/index.ts";
import type {
  DevServerEnhancer,
  DevServerEnhancerContext,
  DevWorkbenchSnapshot,
  DevWorkbenchStatePatch,
} from "../plugins/types.ts";
import { computeCspScriptSha256 } from "../render/behaviors.ts";
import { buildMandatoryCspPolicy } from "../render/html-document.ts";
import { DEV_WORKBENCH_CLIENT_BUNDLE } from "./generated-workbench.ts";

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

function withLocalizedLabels(snapshot: DevWorkbenchSnapshot): DevWorkbenchSnapshot {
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

function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > 65_536) {
        reject(new Error("Payload too large"));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve(text.length > 0 ? JSON.parse(text) : {});
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
    req.on("error", reject);
  });
}

function extractExistingScriptHashesFromCsp(cspContent: string): readonly string[] {
  const match = /script-src\s+([^;]+)/i.exec(cspContent);
  if (match === null || match[1] === undefined) {
    return [];
  }
  return match[1]
    .trim()
    .split(/\s+/)
    .filter((tok) => tok.startsWith("'sha256-"));
}

/**
 * Pure Vanilla `DevServerEnhancer` factory (`Core-Shell 1A` isomorphic boundary):
 * - Mounted by default when `startDevServer()` is called directly from `src/core` (`noPlayground !== true`).
 * - Mounted via `devWorkbenchPlugin` (`ctx.use()`) when driven from the Cordis CLI host.
 * - Never mounted during `buildReport()`, ensuring production HTML stays 100% free of dev artifacts.
 */
export function createDevWorkbenchEnhancer(): DevServerEnhancer {
  const sseClients = new Set<ServerResponse>();
  const workbenchScriptHash = computeCspScriptSha256(DEV_WORKBENCH_CLIENT_BUNDLE);

  function sendSseFrame(res: ServerResponse, event: string, payload: unknown): void {
    res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
  }

  return {
    id: "lion-report:dev-workbench",

    async handleRequest(
      req: IncomingMessage,
      res: ServerResponse,
      ctx: DevServerEnhancerContext,
    ): Promise<boolean> {
      const urlPath = (req.url ?? "/").split("?")[0] ?? "/";

      if (req.method === "GET" && urlPath === "/__lr_events") {
        res.writeHead(200, {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-cache, no-transform",
          connection: "keep-alive",
        });
        res.write(": connected\n\n");
        sendSseFrame(res, "snapshot", withLocalizedLabels(ctx.getSnapshot()));
        sseClients.add(res);
        req.on("close", () => {
          sseClients.delete(res);
        });
        return true;
      }

      if (req.method === "POST" && urlPath === "/__lr_state") {
        try {
          const raw = await readJsonBody(req);
          const obj =
            raw !== null && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
          const patch: DevWorkbenchStatePatch = {
            mode: obj["mode"] === "product" || obj["mode"] === "guide" ? obj["mode"] : undefined,
            theme: typeof obj["theme"] === "string" ? obj["theme"] : undefined,
            template: typeof obj["template"] === "string" ? obj["template"] : undefined,
            lang: typeof obj["lang"] === "string" ? obj["lang"] : undefined,
          };
          const updated = withLocalizedLabels(await ctx.applyStatePatch(patch));
          const body = JSON.stringify({ ok: true, snapshot: updated });
          res.writeHead(200, {
            "content-type": "application/json; charset=utf-8",
            "content-length": String(Buffer.byteLength(body)),
          });
          res.end(body);
        } catch (err) {
          const body = JSON.stringify({
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          });
          res.writeHead(400, { "content-type": "application/json; charset=utf-8" });
          res.end(body);
        }
        return true;
      }

      return false;
    },

    transformHtml(pureHtml: string, snapshot: DevWorkbenchSnapshot): string {
      const localizedSnapshot = withLocalizedLabels(snapshot);
      // Widen ONLY the dev HTTP response `<meta>` CSP to permit `/__lr_events` + `/__lr_state` (`connect-src 'self'`)
      // and the `<lr-dev-workbench>` Shadow DOM script hash.
      const cspMetaRe = /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"\s*\/?>/i;
      const match = cspMetaRe.exec(pureHtml);
      const existingHashes =
        match !== null && match[1] !== undefined
          ? extractExistingScriptHashesFromCsp(match[1])
          : [];
      const combinedHashes = existingHashes.includes(workbenchScriptHash)
        ? existingHashes
        : [...existingHashes, workbenchScriptHash];
      const devCsp = buildMandatoryCspPolicy({
        scriptHashes: combinedHashes,
        connectSrc: "'self'",
      });

      const withDevCsp =
        match !== null
          ? pureHtml.replace(
              cspMetaRe,
              `<meta http-equiv="Content-Security-Policy" content="${escapeHtmlAttr(devCsp)}">`,
            )
          : pureHtml;

      const snapshotAttr = escapeHtmlAttr(JSON.stringify(localizedSnapshot));
      const injection = `<lr-dev-workbench data-lr-snapshot="${snapshotAttr}"></lr-dev-workbench><script data-lr-dev-workbench>${DEV_WORKBENCH_CLIENT_BUNDLE}</script>`;

      const bodyCloseIdx = withDevCsp.lastIndexOf("</body>");
      if (bodyCloseIdx < 0) {
        return `${withDevCsp}${injection}`;
      }
      return `${withDevCsp.slice(0, bodyCloseIdx)}${injection}${withDevCsp.slice(bodyCloseIdx)}`;
    },

    broadcastReload(snapshot: DevWorkbenchSnapshot): void {
      const localized = withLocalizedLabels(snapshot);
      for (const client of sseClients) {
        sendSseFrame(client, "snapshot", localized);
        sendSseFrame(client, "reload", { ok: true });
      }
    },

    dispose(): void {
      for (const client of sseClients) {
        client.end();
      }
      sseClients.clear();
    },
  };
}
