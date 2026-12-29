import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildReport, DEFAULT_REPORT_CONFIG } from "../../src/core/index.ts";
import { CordisPluginHost } from "../../src/cordis/index.ts";
import { pluginVega } from "../../packages/plugin-vega/src/index.ts";
import { pluginGraphviz } from "../../packages/plugin-graphviz/src/index.ts";

const REPO_ROOT = resolve(import.meta.dirname, "../..");
const CLI_BIN = join(REPO_ROOT, "dist", "bin", "cli.js");
const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function runCli(args: string[], cwd: string): string {
  return execFileSync(process.execPath, [CLI_BIN, ...args], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("M3 pack & CLI acceptance", () => {
  it("runs init -> catalog -> local registry add -> check -> deterministic single-file build via dist CLI", () => {
    expect(existsSync(CLI_BIN)).toBe(true);
    const projectDir = createTempDir("lion-report-e2e-cli-");
    const registryDir = createTempDir("lion-report-e2e-reg-");

    // 1. Scaffold local registry with one valid pure-data component
    const compDir = join(registryDir, "components", "NoteBadge");
    mkdirSync(compDir, { recursive: true });
    writeFileSync(
      join(compDir, "manifest.json"),
      JSON.stringify(
        {
          schemaVersion: "0.1",
          kind: "component",
          id: "@e2e/note-badge",
          version: "1.0.0",
          description: "Compact inline note badge",
          license: "MIT",
          author: "e2e",
          engines: { lionReport: ">=0.1.0", tokenContract: "0.1" },
          tagName: "NoteBadge",
          componentKind: "inline",
          slots: "none",
          tokens: [],
        },
        null,
        2,
      ),
      "utf8",
    );
    writeFileSync(
      join(compDir, "schema.json"),
      JSON.stringify(
        {
          type: "object",
          properties: { label: { type: "string", minLength: 1 } },
          required: ["label"],
          additionalProperties: false,
        },
        null,
        2,
      ),
      "utf8",
    );
    writeFileSync(
      join(compDir, "template.liquid"),
      `<lr-e2e-note-badge class="lr-note-badge">{{ label }}</lr-e2e-note-badge>\n`,
      "utf8",
    );
    writeFileSync(
      join(compDir, "style.css"),
      `lr-e2e-note-badge { display: inline-block; padding: 2px 6px; border-radius: 4px; }\n`,
      "utf8",
    );
    writeFileSync(
      join(registryDir, "registry.json"),
      JSON.stringify(
        {
          schemaVersion: "0.1",
          name: "@e2e",
          items: [
            {
              id: "@e2e/note-badge",
              kind: "component",
              version: "1.0.0",
              description: "Compact inline note badge",
              path: "components/NoteBadge",
              files: ["manifest.json", "schema.json", "template.liquid", "style.css"],
            },
          ],
        },
        null,
        2,
      ),
      "utf8",
    );

    // 2. CLI init + catalog --prompt
    runCli(["init", "--force"], projectDir);
    expect(existsSync(join(projectDir, "report.mdx"))).toBe(true);
    expect(existsSync(join(projectDir, ".lion-report", "config.json"))).toBe(true);

    const promptOut = runCli(["catalog", "--prompt"], projectDir);
    expect(promptOut).toContain("Callout");
    expect(promptOut).toContain("KpiGrid");

    // 3. CLI add from local registry + verify lock.json and assets listing
    runCli(["add", `${registryDir}#@e2e/note-badge`], projectDir);
    const lockPath = join(projectDir, ".lion-report", "lock.json");
    expect(existsSync(lockPath)).toBe(true);
    const lockData = JSON.parse(readFileSync(lockPath, "utf8")) as {
      assets: Record<string, { version: string; integrity: string }>;
    };
    expect(lockData.assets["@e2e/note-badge"]?.version).toBe("1.0.0");
    expect(lockData.assets["@e2e/note-badge"]?.integrity).toMatch(/^sha256-/);

    const assetsOut = runCli(["assets"], projectDir);
    expect(assetsOut).toContain("@e2e/note-badge");
    expect(assetsOut).toContain("synced");

    // 4. Write MDX using the installed component, run check + double build
    const reportPath = join(projectDir, "report.mdx");
    writeFileSync(
      reportPath,
      [
        "---",
        'title: "E2E Acceptance Report"',
        'lang: "en"',
        'template: "research"',
        'theme: "editorial"',
        "---",
        "",
        "# Acceptance",
        "",
        '<NoteBadge label="Verified" />',
        "",
      ].join("\n"),
      "utf8",
    );

    runCli(["check", "report.mdx"], projectDir);
    const outA = join(projectDir, "dist-a.html");
    const outB = join(projectDir, "dist-b.html");
    runCli(["build", "report.mdx", "-o", outA], projectDir);
    runCli(["build", "report.mdx", "-o", outB], projectDir);

    const htmlA = readFileSync(outA, "utf8");
    const htmlB = readFileSync(outB, "utf8");
    expect(sha256(htmlA)).toBe(sha256(htmlB));
    expect(htmlA).toContain("<lr-e2e-note-badge");
    expect(htmlA).toContain("Verified");
    expect(htmlA).toContain('http-equiv="Content-Security-Policy"');
  }, 30_000);

  it("compiles Vega-Lite and Graphviz code blocks deterministically via CordisPluginHost", async () => {
    const projectDir = createTempDir("lion-report-e2e-viz-");
    const reportPath = join(projectDir, "viz.mdx");
    writeFileSync(
      reportPath,
      [
        "---",
        'title: "Visualization Acceptance"',
        'lang: "zh-CN"',
        'template: "research"',
        'theme: "editorial"',
        "---",
        "",
        "# 图表与拓扑",
        "",
        "```vega-lite",
        "{",
        '  "data": { "values": [{ "k": "内核", "v": 22.5 }, { "k": "插件", "v": 17.4 }] },',
        '  "mark": "bar",',
        '  "encoding": {',
        '    "x": { "field": "k", "type": "nominal" },',
        '    "y": { "field": "v", "type": "quantitative" }',
        "  }",
        "}",
        "```",
        "",
        "```dot",
        "digraph G {",
        "  rankdir=LR;",
        '  A [label="输入 MDX"];',
        '  B [label="单文件 HTML"];',
        "  A -> B;",
        "}",
        "```",
        "",
      ].join("\n"),
      "utf8",
    );

    const host = new CordisPluginHost({
      projectRoot: projectDir,
      moduleLoader: async (specifier) => {
        if (specifier.includes("plugin-vega")) return { default: pluginVega };
        if (specifier.includes("plugin-graphviz")) return { default: pluginGraphviz };
        throw new Error(`Unexpected plugin specifier: ${specifier}`);
      },
    });
    try {
      await host.syncWithConfig({
        ...DEFAULT_REPORT_CONFIG,
        plugins: ["@lion-report/plugin-vega", "@lion-report/plugin-graphviz"],
      });

      const outA = join(projectDir, "viz-a.html");
      const outB = join(projectDir, "viz-b.html");
      const hooks = host.getHooks();
      await buildReport({
        entryPath: reportPath,
        outputPath: outA,
        projectRoot: projectDir,
        hooks,
      });
      await buildReport({
        entryPath: reportPath,
        outputPath: outB,
        projectRoot: projectDir,
        hooks,
      });

      const htmlA = readFileSync(outA, "utf8");
      const htmlB = readFileSync(outB, "utf8");
      expect(sha256(htmlA)).toBe(sha256(htmlB));
      expect(htmlA).toContain("lr-chart-vega");
      expect(htmlA).toContain("lr-chart-graphviz");
      expect(htmlA).toContain('http-equiv="Content-Security-Policy"');
    } finally {
      await host.dispose();
    }
  });
});
