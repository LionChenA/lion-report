import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  TOOLBAR_EVENT_PATCH,
  TOOLBAR_EVENT_SNAPSHOT,
  buildProjectShowcaseBundle,
  createBuiltinCatalog,
  initReportWorkspace,
  runGate,
  startDevServer,
} from "../../src/core/index.ts";
import { connectViteHmr } from "./hmr-client.ts";

let workspace: string;

beforeEach(async () => {
  workspace = await realpath(await mkdtemp(join(tmpdir(), "lr-workbench-test-")));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

describe("Schema-driven Showcase Master Guide & Astro Dev Toolbar Hot-Reload", () => {
  it("auto-generates bilingual showcase covering all 7 primitives and enum variants, passing the Safe MDX gate", async () => {
    const bundle = await buildProjectShowcaseBundle({
      projectRoot: workspace,
      userConfigDir: join(workspace, "no-user"),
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

  it("hot-reloads product edits, syncs Tier-2 additions, reports gate diagnostics, and switches state via toolbar", async () => {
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
      expect(await (await fetch(handle.url)).text()).toContain("示例报告");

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

      const isSnapshot = (m: Record<string, unknown>): boolean =>
        m["type"] === "custom" && m["event"] === TOOLBAR_EVENT_SNAPSHOT;
      const diagCodesOf = (
        m: Record<string, unknown>,
      ): readonly { code?: string; severity?: string }[] =>
        (m["data"] as { diagnostics?: readonly { code?: string; severity?: string }[] } | undefined)
          ?.diagnostics ?? [];
      const catalogNamesOf = (m: Record<string, unknown>): readonly { name?: string }[] =>
        (m["data"] as { catalogEntries?: readonly { name?: string }[] } | undefined)
          ?.catalogEntries ?? [];

      hmr.clearQueue();
      const assetSnapshotReady = hmr.waitForMessage(
        "asset-snapshot",
        (m) =>
          isSnapshot(m) &&
          catalogNamesOf(m).length === 8 &&
          catalogNamesOf(m).some((entry) => entry.name === "MetricPill"),
      );
      const assetReloadReady = hmr.waitForMessage(
        "asset-reload",
        (m) => m["type"] === "full-reload",
      );
      const compDir = join(workspace, ".lion-report", "components", "MetricPill");
      await mkdir(compDir, { recursive: true });
      await writeFile(
        join(compDir, "primitive.json"),
        JSON.stringify({
          kind: "inline",
          description: "Inline metric pill",
          slots: "inline-text",
          tokens: ["colors.accent"],
          props: { unit: "string" },
        }),
      );
      await writeFile(
        join(compDir, "MetricPill.astro"),
        '---\nconst { unit = "" } = Astro.props;\n---\n<span class="metric-pill"><slot />{unit}</span>\n',
      );
      await writeFile(
        join(compDir, "manifest.json"),
        JSON.stringify({
          kind: "component",
          schemaVersion: 1,
          name: "MetricPill",
          version: "0.1.0",
          description: "Custom metric pill",
          entry: "MetricPill.astro",
        }),
      );
      await Promise.all([assetSnapshotReady, assetReloadReady]);
      expect(await readFile(initRes.guideZhPath, "utf8")).toContain("`MetricPill`");
      expect(await readFile(initRes.guideEnPath, "utf8")).toContain("`MetricPill`");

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

      hmr.clearQueue();
      const switchSnapshotReady = hmr.waitForMessage("toolbar-snapshot", (m) => {
        if (!isSnapshot(m)) return false;
        const state = (m["data"] as { state?: { sourceMode?: string; theme?: string } } | undefined)
          ?.state;
        return state?.sourceMode === "showcase" && state.theme === "technical";
      });
      const switchReloadReady = hmr.waitForMessage(
        "toolbar-reload",
        (m) => m["type"] === "full-reload",
      );
      hmr.sendCustom(TOOLBAR_EVENT_PATCH, {
        sourceMode: "showcase",
        theme: "technical",
        template: "research",
      });
      await Promise.all([switchSnapshotReady, switchReloadReady]);
      const showcaseHtml = await (await fetch(handle.url)).text();
      expect(showcaseHtml).toContain("lion-report 全特性基准母版与 Product 使用指南");
      expect(showcaseHtml).toContain("MetricPill");
      expect(showcaseHtml).toContain("#F6F8FA");
      expect(showcaseHtml).toContain("lr-toc-sidebar");
    } finally {
      hmr.close();
      await handle.stop();
    }
  }, 180_000);

  it("reports toolbarEnabled=false for noPlayground dev servers", async () => {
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
    try {
      expect(handle.toolbarEnabled).toBe(false);
      expect(await (await fetch(handle.url)).text()).toContain("示例报告");
    } finally {
      await handle.stop();
    }
  }, 120_000);
});
