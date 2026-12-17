import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  buildProjectShowcaseBundle,
  createBuiltinCatalog,
  initReportWorkspace,
  runGate,
  startDevServer,
} from "../../src/core/index.ts";
import {
  WORKBENCH_CLIENT_PUBLIC_PATH,
  WORKBENCH_EVENT_CSS_UPDATE,
  WORKBENCH_EVENT_PATCH_STATE,
  WORKBENCH_EVENT_SNAPSHOT,
} from "../../src/vite/index.ts";
import { connectViteHmr } from "./hmr-client.ts";

let workspace: string;

beforeEach(async () => {
  workspace = await realpath(await mkdtemp(join(tmpdir(), "lr-workbench-test-")));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

describe("Schema-driven Showcase Master Guide & Vite 8 HMR Dev Workbench", () => {
  it("auto-generates bilingual showcase covering all 7 primitives and enum variants, passing the Safe MDX gate", async () => {
    const bundle = await buildProjectShowcaseBundle({
      projectRoot: workspace,
    });
    const catalog = createBuiltinCatalog();
    const zhMdx = bundle.zhMdx.replace(/^---[\s\S]*?---\n/, "");
    const enMdx = bundle.enMdx.replace(/^---[\s\S]*?---\n/, "");
    expect(runGate(zhMdx, catalog).ok).toBe(true);
    expect(runGate(enMdx, catalog).ok).toBe(true);
    expect(catalog.list()).toHaveLength(7);
    for (const primitive of catalog.list()) {
      expect(zhMdx).toContain(`<${primitive.name}`);
      expect(enMdx).toContain(`<${primitive.name}`);
    }
    for (const needle of [
      'tone="verdict"',
      'tone="danger"',
      'status: "blocked"',
      'status="superseded"',
      'width="prose"',
      'width="wide"',
      'width="full"',
      "compact={true}",
    ]) {
      expect(zhMdx).toContain(needle);
      expect(enMdx).toContain(needle);
    }
  });

  it("supports zero-reload lr:css-update on theme switches, syncs pure-data Tier-2 components, reports gate errors, and serves workbench client via Oxc", async () => {
    const initRes = await initReportWorkspace({
      targetDir: workspace,
      template: "brief",
      lang: "zh",
      userConfigDir: join(workspace, "no-user"),
    });
    const handle = await startDevServer({
      entryPath: initRes.reportPath,
      projectRoot: workspace,
      userConfigDir: join(workspace, "no-user"),
    });
    const hmr = await connectViteHmr(handle.port);
    try {
      await hmr.waitForMessage("connected", (m) => m["type"] === "connected");
      const initialHtml = await (await fetch(handle.url)).text();
      expect(initialHtml).toContain("示例报告");
      expect(initialHtml).toContain("<lr-dev-workbench");

      // Verify `/@lr/workbench-client` is served as TS-stripped ESM (no `SyntaxError`, no `403` in external workspace)
      const clientRes = await fetch(new URL(WORKBENCH_CLIENT_PUBLIC_PATH, handle.url));
      expect(clientRes.status).toBe(200);
      const clientJs = await clientRes.text();
      expect(clientJs).toContain("lr:css-update");
      expect(clientJs).not.toContain("interface WorkbenchElement");

      const isSnapshot = (m: Record<string, unknown>): boolean =>
        m["type"] === "custom" && m["event"] === WORKBENCH_EVENT_SNAPSHOT;
      const isCssUpdate = (m: Record<string, unknown>): boolean =>
        m["type"] === "custom" && m["event"] === WORKBENCH_EVENT_CSS_UPDATE;
      const diagCodesOf = (
        m: Record<string, unknown>,
      ): readonly { code?: string; severity?: string }[] =>
        (m["data"] as { diagnostics?: readonly { code?: string; severity?: string }[] } | undefined)
          ?.diagnostics ?? [];
      const catalogNamesOf = (m: Record<string, unknown>): readonly string[] =>
        (m["data"] as { catalogNames?: readonly string[] } | undefined)?.catalogNames ?? [];

      // 1. Theme-only switch -> instant `lr:css-update` (zero `full-reload`) AND in-memory `F5` HTML sync!
      hmr.clearQueue();
      const cssSwapReady = hmr.waitForMessage("css-update", (m) => isCssUpdate(m));
      hmr.sendCustom(WORKBENCH_EVENT_PATCH_STATE, { theme: "technical" });
      const cssMsg = await cssSwapReady;
      const cssPayload = cssMsg["data"] as {
        readonly css: string;
        readonly assetsProvenance: string;
        readonly snapshot: { readonly activeTheme: string };
      };
      expect(cssPayload.snapshot.activeTheme).toBe("technical");
      expect(cssPayload.css).toMatch(/#f6f8fa/i);
      expect(cssPayload.assetsProvenance).toContain("theme=@lion-report/technical@0.1.0");
      expect(await (await fetch(handle.url)).text()).toMatch(/#f6f8fa/i);

      // 2. Product MDX body edit -> `full-reload`
      hmr.clearQueue();
      const productReload = hmr.waitForMessage(
        "product-reload",
        (m) => m["type"] === "full-reload",
      );
      const updatedReport = (await readFile(initRes.reportPath, "utf8")).replace(
        "示例报告",
        "实时热更新后的业务报告",
      );
      await writeFile(initRes.reportPath, updatedReport, "utf8");
      await productReload;
      expect(await (await fetch(handle.url)).text()).toContain("实时热更新后的业务报告");

      // 3. Pure-data `manifest.json` (`0.1`) Tier-2 component live sync -> catalog grows to 8 + Master Guide synced (zero unnecessary reload of unused product page!)
      hmr.clearQueue();
      const assetSnapshotReady = hmr.waitForMessage(
        "asset-snapshot",
        (m) =>
          isSnapshot(m) &&
          catalogNamesOf(m).length === 8 &&
          catalogNamesOf(m).includes("MetricPill"),
      );
      const compDir = join(workspace, ".lion-report", "components", "MetricPill");
      await mkdir(compDir, { recursive: true });
      await writeFile(
        join(compDir, "schema.json"),
        JSON.stringify({
          $schema: "https://json-schema.org/draft/2020-12/schema",
          type: "object",
          additionalProperties: false,
          properties: {
            unit: { type: "string" },
          },
        }),
      );
      await writeFile(
        join(compDir, "template.liquid"),
        '<span class="metric-pill">{% slot %}{% if unit %}{{ unit }}{% endif %}</span>\n',
      );
      await writeFile(join(compDir, "style.css"), ".metric-pill { font-weight: 600; }\n");
      await writeFile(
        join(compDir, "manifest.json"),
        JSON.stringify({
          schemaVersion: "0.1",
          id: "@local/metric-pill",
          kind: "component",
          version: "0.1.0",
          description: "Custom metric pill",
          license: "MIT",
          author: "local",
          engines: { lionReport: ">=0.1.0 <0.2.0", tokenContract: "0.1" },
          tagName: "MetricPill",
          componentKind: "inline",
          slots: "inline-text",
          tokens: ["colors.accent"],
        }),
      );
      await assetSnapshotReady;
      expect(await readdir(join(workspace, ".lion-report"))).toEqual(["components", "config.json"]);

      // Switching Workbench to Master Guide renders dynamic catalog (including MetricPill) without writing to .lion-report/
      hmr.clearQueue();
      const guideReload = hmr.waitForMessage(
        "guide-mode-reload",
        (m) => m["type"] === "full-reload",
      );
      hmr.sendCustom(WORKBENCH_EVENT_PATCH_STATE, { mode: "guide", theme: "technical" });
      await guideReload;
      expect(await (await fetch(handle.url)).text()).toContain("MetricPill");
      expect(await readdir(join(workspace, ".lion-report"))).toEqual(["components", "config.json"]);

      hmr.clearQueue();
      const backToProduct = hmr.waitForMessage(
        "product-mode-reload",
        (m) => m["type"] === "full-reload",
      );
      hmr.sendCustom(WORKBENCH_EVENT_PATCH_STATE, { mode: "product" });
      await backToProduct;

      // 4. Broken MDX edit -> reports `unknown-tag` diagnostic without crashing HTTP preview, then auto-recovers
      hmr.clearQueue();
      const brokenDiagReady = hmr.waitForMessage(
        "broken-diag",
        (m) => isSnapshot(m) && diagCodesOf(m).some((d) => d.code === "unknown-tag"),
      );
      await writeFile(initRes.reportPath, `${updatedReport}\n<UnknownBrokenTag />\n`, "utf8");
      await brokenDiagReady;
      expect((await (await fetch(handle.url)).text()).length).toBeGreaterThan(0);

      hmr.clearQueue();
      const recoveredSnapshotReady = hmr.waitForMessage(
        "recovered-snapshot",
        (m) => isSnapshot(m) && !diagCodesOf(m).some((d) => d.severity === "error"),
      );
      const recoveredReloadReady = hmr.waitForMessage(
        "recovered-reload",
        (m) => m["type"] === "full-reload",
      );
      await writeFile(initRes.reportPath, updatedReport, "utf8");
      await Promise.all([recoveredSnapshotReady, recoveredReloadReady]);
      expect(await (await fetch(handle.url)).text()).toContain("实时热更新后的业务报告");

      // 5. Switch to Master Guide + `research` template via workbench WebSocket RPC
      hmr.clearQueue();
      const switchSnapshotReady = hmr.waitForMessage("guide-snapshot", (m) => {
        if (!isSnapshot(m)) return false;
        const data = m["data"] as
          | { mode?: string; activeTheme?: string; activeTemplate?: string }
          | undefined;
        return (
          data?.mode === "guide" &&
          data.activeTheme === "technical" &&
          data.activeTemplate === "research"
        );
      });
      const switchReloadReady = hmr.waitForMessage(
        "guide-reload",
        (m) => m["type"] === "full-reload",
      );
      hmr.sendCustom(WORKBENCH_EVENT_PATCH_STATE, {
        mode: "guide",
        theme: "technical",
        template: "research",
      });
      await Promise.all([switchSnapshotReady, switchReloadReady]);
      const showcaseHtml = await (await fetch(handle.url)).text();
      expect(showcaseHtml).toContain("lion-report 全特性基准母版与 Product 使用指南");
      expect(showcaseHtml).toContain("MetricPill");
      expect(showcaseHtml).toMatch(/#f6f8fa/i);
      expect(showcaseHtml).toContain("lr-toc-sidebar");
    } finally {
      hmr.close();
      await handle.stop();
    }
  }, 120_000);

  it("serves initial gate-error fallback shell with workbench mounted when existing entry fails Gate, while missing entry exits 2", async () => {
    await expect(
      startDevServer({
        entryPath: join(workspace, "does-not-exist.mdx"),
        projectRoot: workspace,
        userConfigDir: join(workspace, "no-user"),
      }),
    ).rejects.toMatchObject({ code: "input-not-found", exitCode: 2 });

    const brokenEntry = join(workspace, "broken-initial.mdx");
    await writeFile(
      brokenEntry,
      "---\ntitle: Broken Boot\nlang: en\n---\n\n<UnregisteredBootTag />\n",
      "utf8",
    );

    const handle = await startDevServer({
      entryPath: brokenEntry,
      projectRoot: workspace,
      userConfigDir: join(workspace, "no-user"),
    });
    const hmr = await connectViteHmr(handle.port);
    try {
      await hmr.waitForMessage("connected", (m) => m["type"] === "connected");
      const fallbackHtml = await (await fetch(handle.url)).text();
      expect(fallbackHtml).toContain("unknown-tag");
      expect(fallbackHtml).toContain("<lr-dev-workbench");
      expect(fallbackHtml).toContain(WORKBENCH_CLIENT_PUBLIC_PATH);

      hmr.clearQueue();
      const reloadReady = hmr.waitForMessage("recover-boot", (m) => m["type"] === "full-reload");
      await writeFile(
        brokenEntry,
        "---\ntitle: Recovered Boot\nlang: en\n---\n\nHealthy paragraph after boot fix.\n",
        "utf8",
      );
      await reloadReady;
      expect(await (await fetch(handle.url)).text()).toContain("Healthy paragraph after boot fix.");
    } finally {
      hmr.close();
      await handle.stop();
    }
  }, 120_000);

  it("hot-reloads local TypeScript Cordis plugins via Vite ssrLoadModule", async () => {
    await mkdir(join(workspace, ".lion-report"), { recursive: true });
    const pluginPath = join(workspace, "banner-plugin.ts");
    await writeFile(
      pluginPath,
      [
        "export function bannerPlugin(ctx: { report: { registerStaticComponent(d: unknown): void } }): void {",
        "  ctx.report.registerStaticComponent({",
        '    id: "@local/banner",',
        '    tagName: "BannerBox",',
        '    componentKind: "block",',
        '    description: "Custom TS banner",',
        '    slots: "markdown",',
        "    tokens: [],",
        '    jsonSchema: { type: "object", additionalProperties: false, properties: {} },',
        '    render: (_props: Record<string, unknown>, slotHtml: string) => `<div class="v1-banner">V1:${slotHtml}</div>`,',
        "  });",
        "}",
        "export { bannerPlugin as default };",
      ].join("\n"),
      "utf8",
    );
    await writeFile(
      join(workspace, ".lion-report", "config.json"),
      JSON.stringify({ plugins: ["./banner-plugin.ts"] }),
      "utf8",
    );
    const reportPath = join(workspace, "report.mdx");
    await writeFile(
      reportPath,
      "---\ntitle: Plugin Reload\nlang: en\n---\n\n<BannerBox>Hello</BannerBox>\n",
      "utf8",
    );

    const handle = await startDevServer({
      entryPath: reportPath,
      projectRoot: workspace,
      userConfigDir: join(workspace, "no-user"),
    });
    const hmr = await connectViteHmr(handle.port);
    try {
      await hmr.waitForMessage("connected", (m) => m["type"] === "connected");
      expect(await (await fetch(handle.url)).text()).toContain("v1-banner");

      hmr.clearQueue();
      const reloadReady = hmr.waitForMessage("plugin-reload", (m) => m["type"] === "full-reload");
      const v2Source = (await readFile(pluginPath, "utf8"))
        .replace("v1-banner", "v2-hot-banner")
        .replace("V1:", "V2:");
      await writeFile(pluginPath, v2Source, "utf8");
      await reloadReady;

      const afterHtml = await (await fetch(handle.url)).text();
      expect(afterHtml).toContain("v2-hot-banner");
      expect(afterHtml).not.toContain("v1-banner");
    } finally {
      hmr.close();
      await handle.stop();
    }
  }, 120_000);

  it("reports workbenchEnabled=false, serves 404 for /__playground, and falls back to full-reload on CSS edits", async () => {
    const initRes = await initReportWorkspace({
      targetDir: workspace,
      template: "brief",
      lang: "zh",
      userConfigDir: join(workspace, "no-user"),
    });
    const handle = await startDevServer({
      entryPath: initRes.reportPath,
      projectRoot: workspace,
      userConfigDir: join(workspace, "no-user"),
      noPlayground: true,
    });
    const hmr = await connectViteHmr(handle.port);
    try {
      await hmr.waitForMessage("connected", (m) => m["type"] === "connected");
      expect(handle.workbenchEnabled).toBe(false);
      const html = await (await fetch(handle.url)).text();
      expect(html).toContain("示例报告");
      expect(html).not.toContain("<lr-dev-workbench");
      expect((await fetch(new URL("__playground", handle.url))).status).toBe(404);

      hmr.clearQueue();
      const reloadReady = hmr.waitForMessage(
        "no-playground-css-reload",
        (m) => m["type"] === "full-reload",
      );
      await writeFile(
        initRes.configPath,
        JSON.stringify({ defaults: { theme: "technical", template: "brief", lang: "zh" } }),
        "utf8",
      );
      await reloadReady;
      expect(await (await fetch(handle.url)).text()).toMatch(/#f6f8fa/i);
    } finally {
      hmr.close();
      await handle.stop();
    }
  }, 120_000);
});
