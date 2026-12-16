import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isMainThread } from "node:worker_threads";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runCli } from "../../src/bin/cli.ts";
import { buildReport, inspectSingleFileHtml } from "../../src/core/index.ts";
import type { CliJsonEnvelope } from "../../src/core/index.ts";

const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const SVG_CHART =
  '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><rect width="120" height="40" fill="#1D4058"/></svg>';

const RICH_MDX = [
  '---\ntitle: "Matrix Verification"\nsubtitle: "All 7 primitives"\nlang: en\nsummary: "Matrix test"\n---\n',
  "## Overview\n",
  '<Callout tone="verdict" title="Verdict">All gates passed.</Callout>',
  '<KpiGrid columns={2} items={[{ label: "P99", value: "12ms", tone: "success" }, { label: "Err", value: "0", tone: "neutral" }]} />',
  "\n### Breakdown\n",
  '<Compare caption="Runtime" highlight={2}>\n\n| Runtime | JS |\n| --- | --- |\n| Vanilla | 0 KB |\n| Islands | 40 KB |\n\n</Compare>',
  '<Timeline items={[{ date: "2026-12-01", title: "Spec", status: "done" }, { date: "2026-12-07", title: "E2E", status: "active" }]} />',
  '<Decision title="Static Output" status="approved" owner="core">Zero hydration.</Decision>',
  '<Figure src="./chart.svg" alt="Flow" caption="Pipeline" width="wide" />',
  'Status: <Badge tone="success">shipped</Badge>.\n',
  "```html\n<script src='https://evil.example/x.js'></script>\n```\n",
  "<details>\n<summary>Trace</summary>\n\nPress <kbd>Enter</kbd> to inspect.\n\n</details>\n",
].join("\n");

let workspace: string;
let savedEnv: readonly [string, string | undefined, string | undefined];

const cliCap = (
  cwd: string,
): {
  stdout: string[];
  io: {
    cwd: string;
    userConfigDir: string;
    stdout: (c: string) => void;
    stderr: () => void;
  };
} => {
  const stdout: string[] = [];
  return {
    stdout,
    io: {
      cwd,
      userConfigDir: join(cwd, "no-user"),
      stdout: (c) => stdout.push(c),
      stderr: () => undefined,
    },
  };
};

beforeEach(async () => {
  savedEnv = [process.cwd(), process.env["TMPDIR"], process.env["HOME"]];
  workspace = await realpath(await mkdtemp(join(tmpdir(), "lr-e2e-matrix-")));
  const isoTmp = join(workspace, "tmp");
  await mkdir(isoTmp, { recursive: true });
  process.env["TMPDIR"] = isoTmp;
  process.env["HOME"] = workspace;
  if (isMainThread) process.chdir(workspace);
  await writeFile(join(workspace, "chart.svg"), SVG_CHART);
  await writeFile(join(workspace, "rich.mdx"), RICH_MDX);
});

afterEach(async () => {
  if (isMainThread) process.chdir(savedEnv[0]);
  if (savedEnv[1] === undefined) delete process.env["TMPDIR"];
  else process.env["TMPDIR"] = savedEnv[1];
  if (savedEnv[2] === undefined) delete process.env["HOME"];
  else process.env["HOME"] = savedEnv[2];
  await rm(workspace, { recursive: true, force: true });
});

describe("E2E matrix, determinism, bilingual, and custom asset pipeline", () => {
  it.each<{ template: "brief" | "research"; theme: "editorial" | "technical"; bgHex: string }>([
    { template: "brief", theme: "editorial", bgHex: "#F8F6F1" },
    { template: "brief", theme: "technical", bgHex: "#F6F8FA" },
    { template: "research", theme: "editorial", bgHex: "#F8F6F1" },
    { template: "research", theme: "technical", bgHex: "#F6F8FA" },
  ])(
    "builds byte-deterministic, guard-clean single-file HTML for $template x $theme",
    async ({ template, theme, bgHex }) => {
      const entryPath = join(workspace, "rich.mdx");
      const outA = join(workspace, `${template}-${theme}-a.html`);
      const outB = join(workspace, `${template}-${theme}-b.html`);
      const shared = {
        entryPath,
        template,
        theme,
        projectRoot: workspace,
      };
      const runA = await buildReport({ ...shared, outputPath: outA });
      await buildReport({ ...shared, outputPath: outB });

      expect(runA.guard.ok).toBe(true);
      expect(runA.guard.diagnostics).toEqual([]);
      const htmlA = await readFile(outA, "utf8");
      expect(inspectSingleFileHtml(htmlA)).toEqual([]);
      expect(htmlA).toBe(await readFile(outB, "utf8"));
      expect(htmlA.toLowerCase()).toContain(bgHex.toLowerCase());
      expect(htmlA).toContain("data:image/svg+xml;base64,");
      expect(htmlA).toContain('data-highlight="2"');
      expect(htmlA).toContain("evil.example/x.js");
      expect(htmlA).toContain("<details>");
      expect(htmlA).not.toContain('class="lr-date"');
      for (const cls of "lr-callout,lr-kpi-grid,lr-compare,lr-timeline,lr-decision,lr-figure,lr-badge".split(
        ",",
      )) {
        expect(htmlA).toContain(cls);
      }
      if (template === "brief") {
        expect(htmlA).toMatch(/max-width:\s*72ch/);
        expect(htmlA).not.toContain('<nav class="lr-toc-sidebar"');
      } else {
        expect(htmlA).toContain('<nav class="lr-toc-sidebar"');
        expect(htmlA).toContain('<details class="lr-toc-mobile"');
      }
    },
    120_000,
  );

  it("omits both research TOC elements when a document has zero h2 headings", async () => {
    const noH2 = join(workspace, "no-h2.mdx");
    const outPath = join(workspace, "no-h2.html");
    await writeFile(noH2, "---\ntitle: No H2\n---\n\n### Subheading Only\n\nBody.\n");
    const res = await buildReport({
      entryPath: noH2,
      outputPath: outPath,
      template: "research",
      theme: "editorial",
      projectRoot: workspace,
    });
    expect(res.guard.ok).toBe(true);
    const html = await readFile(outPath, "utf8");
    expect(html).toContain('data-has-toc="false"');
    expect(html).not.toContain('<nav class="lr-toc-sidebar"');
    expect(html).not.toContain('<details class="lr-toc-mobile"');
  }, 120_000);

  it("compiles a dual-file --alt bilingual report via CLI with prefixed IDs and 2 behavior scripts", async () => {
    const zhPath = join(workspace, "zh.mdx");
    const enPath = join(workspace, "en.mdx");
    await writeFile(zhPath, "---\ntitle: 中文报告\nlang: zh\n---\n\n## 系统概览\n\n内容。\n");
    await writeFile(
      enPath,
      "---\ntitle: English Report\nlang: en\n---\n\n## System Overview\n\nBody.\n",
    );
    const cap = cliCap(workspace);
    const argv = [
      "build",
      zhPath,
      "--alt",
      enPath,
      "--template",
      "research",
      "--theme",
      "editorial",
      "--json",
    ];
    expect(await runCli(argv, cap.io)).toBe(0);
    const env = JSON.parse(cap.stdout.join("")) as CliJsonEnvelope;
    expect(env.ok).toBe(true);
    const html = await readFile(env.output?.path ?? "", "utf8");
    expect(inspectSingleFileHtml(html)).toEqual([]);
    expect(html).toContain('data-lang-pane="zh"');
    expect(html).toContain('data-lang-pane="en"');
    expect(html).toContain('id="zh-');
    expect(html).toContain('id="en-');
    const scripts = [...html.matchAll(/data-lr-behavior-script="([^"]+)"/g)].map((m) => m[1]);
    expect(scripts.sort()).toEqual(["lang-toggle", "theme-toggle"]);
  }, 120_000);

  it("accepts external --theme DESIGN.md and Tier-2 StatChip pure-data component in closed catalog", async () => {
    const baseDesign = await readFile(join(REPO_ROOT, "assets/themes/editorial/DESIGN.md"), "utf8");
    await writeFile(
      join(workspace, "custom-DESIGN.md"),
      baseDesign.replace('background: "#F8F6F1"', 'background: "#FEF9EF"'),
    );
    const chipDir = join(workspace, ".lion-report", "components", "StatChip");
    await mkdir(chipDir, { recursive: true });
    await writeFile(
      join(chipDir, "manifest.json"),
      JSON.stringify({
        kind: "component",
        schemaVersion: "0.1",
        id: "@local/stat-chip",
        version: "0.1.0",
        description: "Chip",
        license: "MIT",
        author: "local",
        engines: { lionReport: ">=0.1.0 <0.2.0", tokenContract: "0.1" },
        tagName: "StatChip",
        componentKind: "block",
        slots: "none",
        tokens: ["colors.card"],
      }),
    );
    await writeFile(
      join(chipDir, "schema.json"),
      JSON.stringify({
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        additionalProperties: false,
        required: ["label", "value"],
        properties: {
          label: { type: "string" },
          value: { type: "string" },
        },
      }),
    );
    await writeFile(
      join(chipDir, "template.liquid"),
      '<div class="lr-stat-chip"><span>{{ label }}</span><strong>{{ value }}</strong></div>\n',
    );
    await writeFile(join(chipDir, "style.css"), ".lr-stat-chip { display: flex; gap: 0.5rem; }\n");
    const docPath = join(workspace, "custom.mdx");
    const outPath = join(workspace, "custom.html");
    await writeFile(
      docPath,
      "---\ntitle: Custom\n---\n\n## Metrics\n\n<StatChip label='P99' value='12ms' />\n",
    );
    const cap = cliCap(workspace);
    expect(
      await runCli(
        ["build", docPath, "--theme", "./custom-DESIGN.md", "-o", outPath, "--json"],
        cap.io,
      ),
    ).toBe(0);
    expect((JSON.parse(cap.stdout.join("")) as CliJsonEnvelope).ok).toBe(true);
    const html = await readFile(outPath, "utf8");
    expect(inspectSingleFileHtml(html)).toEqual([]);
    expect(html).toMatch(/#fef9ef/i);
    expect(html).toContain("<lr-local-stat-chip>");
    expect(html).toContain("lr-stat-chip");
    expect(html).toContain("P99");
    expect(html).toContain("12ms");
  }, 120_000);
});
