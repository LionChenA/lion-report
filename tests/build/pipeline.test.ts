import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildReport, checkReport, startDevServer } from "../../src/core/build/index.ts";

const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const PNG_1PX =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const SVG_FIXTURE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" fill="#1D4058"/><text x="10" y="45" font-size="14" fill="#F8F6F1">pipeline</text></svg>';

const REPORT_MD = `---
title: "季度运维报告"
lang: zh
---

## 方法与数据

管线见 <Figure src="./diagram.svg" alt="流程图" caption="管线示意" width="wide" />

![点阵图](./dot.png)

<Callout tone="verdict" title="结论">指标达标。</Callout>

| 指标 | 数值 |
| --- | --- |
| 可用性 | 99.9% |

<details>
<summary>细节</summary>

成本预算 \\{n\\} 个单位,超出需审批。

</details>
`;

const REPORT_ALT_MD = `---
title: "Quarterly Ops Report"
lang: en
---

## Method and Data

<Badge tone="success">stable</Badge> metrics across the fleet.

## Findings

Second section for TOC depth.
`;

const REPORT_BAD_MD = `---
title: "broken"
---

<EvilWidget />
`;

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "lr-build-test-"));
  await writeFile(join(root, "report.mdx"), REPORT_MD);
  await writeFile(join(root, "report-alt.mdx"), REPORT_ALT_MD);
  await writeFile(join(root, "report-bad.mdx"), REPORT_BAD_MD);
  await writeFile(join(root, "diagram.svg"), SVG_FIXTURE);
  await writeFile(join(root, "dot.png"), Buffer.from(PNG_1PX, "base64"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("checkReport", () => {
  it("passes fast preflight with inlined media and builtin theme fallback", async () => {
    const result = await checkReport({ entryPath: join(root, "report.mdx"), projectRoot: root });
    expect(result.lang).toBe("zh");
    expect(result.template).toBe("brief");
    expect(result.theme).toBe("editorial");
    expect(result.context.bilingual).toBe(false);
    expect(result.context.inlineCss).toContain("--color-background");
    expect(result.context.inlineCss).toContain("light-dark(");
    expect(result.dataUris.map((media) => media.rawSrc).sort()).toEqual([
      "./diagram.svg",
      "./dot.png",
    ]);
  });

  it("short-circuits gate errors with exitCode 1", async () => {
    await expect(
      checkReport({ entryPath: join(root, "report-bad.mdx"), projectRoot: root }),
    ).rejects.toMatchObject({ code: "safe-mdx-gate-failed", exitCode: 1 });
  });

  it("maps missing input to exitCode 2", async () => {
    await expect(
      checkReport({ entryPath: join(root, "missing.md"), projectRoot: root }),
    ).rejects.toMatchObject({ code: "input-not-found", exitCode: 2 });
  });
});

describe("buildReport", () => {
  it("produces a single-file html with both media forms inlined and zero residue", async () => {
    const result = await buildReport({ entryPath: join(root, "report.mdx"), projectRoot: root });
    expect(result.outputPath).toBe(join(root, "report.html"));
    const html = await readFile(result.outputPath, "utf8");
    expect(html).toContain("data:image/svg+xml;base64,");
    expect(html).toContain("data:image/png;base64,");
    expect(html).toContain('id="方法与数据"');
    expect(result.bytes).toBeGreaterThan(1000);
    const residue = await readdir(root);
    expect(residue.sort()).toEqual([
      "diagram.svg",
      "dot.png",
      "report-alt.mdx",
      "report-bad.mdx",
      "report.html",
      "report.mdx",
    ]);
  }, 180_000);

  it("rejects -o - with exitCode 2", async () => {
    await expect(
      buildReport({ entryPath: join(root, "report.mdx"), outputPath: "-", projectRoot: root }),
    ).rejects.toMatchObject({ code: "invalid-output-path", exitCode: 2 });
  });

  it("emits bilingual panes, prefixed heading ids, and exactly 2 controlled behavior scripts", async () => {
    const result = await buildReport({
      entryPath: join(root, "report.mdx"),
      altPath: join(root, "report-alt.mdx"),
      projectRoot: root,
    });
    const html = await readFile(result.outputPath, "utf8");
    expect(html).toContain('data-lang-pane="zh"');
    expect(html).toContain('data-lang-pane="en"');
    expect(html).toContain('id="zh-');
    expect(html).toContain('id="en-');
    const scripts = [...html.matchAll(/data-lr-behavior-script="([^"]+)"/g)].map(
      (match) => match[1],
    );
    expect(scripts.sort()).toEqual(["lang-toggle", "theme-toggle"]);
  }, 180_000);

  it("compiles pure CommonMark .md with bare <, {}, autolinks, inline-formatted TOC headings, and blocks nested disallowed raw HTML", async () => {
    const mdPath = join(root, "standard-prose.md");
    const mdOut = join(root, "standard-prose.html");
    await writeFile(
      mdPath,
      [
        "---",
        'title: "Pure CommonMark Report"',
        "lang: en",
        "toc: true",
        "---",
        "",
        "## `buildReport()` & **Latency**",
        "",
        " Threshold p < 0.05 and budget {n} units; see <https://example.com/spec>.",
        "",
        "<details open>",
        "<summary> Bounds </summary>",
        "",
        "a < b and {x: 1} need zero escaping.",
        "",
        "</details>",
        "",
      ].join("\n"),
      "utf8",
    );
    const built = await buildReport({ entryPath: mdPath, outputPath: mdOut, projectRoot: root });
    expect(built.guard.ok).toBe(true);
    const html = await readFile(mdOut, "utf8");
    expect(html).toContain('href="#buildreport-latency"');
    expect(html).toContain('id="buildreport-latency"');
    expect(html).toContain("p &lt; 0.05 and budget {n} units");

    const badHtmlMd = join(root, "bad-raw-html.md");
    await writeFile(
      badHtmlMd,
      "---\ntitle: Bad HTML Block\n---\n\n<details>\n<summary>ok</summary>\n<div>not allowed</div>\n</details>\n",
      "utf8",
    );
    await expect(checkReport({ entryPath: badHtmlMd, projectRoot: root })).rejects.toMatchObject({
      code: "safe-mdx-gate-failed",
      exitCode: 1,
    });
  });

  it("supports custom pure-data 0.1 builtinAssetsDir overrides", async () => {
    const customBuiltin = join(root, "custom-builtin");
    await mkdir(join(customBuiltin, "themes", "editorial"), { recursive: true });
    await mkdir(join(customBuiltin, "templates", "brief"), { recursive: true });

    await writeFile(
      join(customBuiltin, "themes", "editorial", "manifest.json"),
      JSON.stringify({
        kind: "theme",
        schemaVersion: "0.1",
        id: "@custom/editorial",
        version: "0.1.0",
        description: "custom editorial fixture",
        license: "MIT",
        author: "test",
        engines: { lionReport: ">=0.1.0 <0.2.0", tokenContract: "0.1" },
      }),
    );
    await writeFile(
      join(customBuiltin, "themes", "editorial", "DESIGN.md"),
      await readFile(join(REPO_ROOT, "assets/themes/editorial/DESIGN.md"), "utf8"),
    );

    await writeFile(
      join(customBuiltin, "templates", "brief", "manifest.json"),
      JSON.stringify({
        kind: "template",
        schemaVersion: "0.1",
        id: "@custom/brief",
        version: "0.1.0",
        description: "custom brief fixture",
        license: "MIT",
        author: "test",
        engines: { lionReport: ">=0.1.0 <0.2.0", tokenContract: "0.1" },
        defaultToc: false,
      }),
    );
    await writeFile(
      join(customBuiltin, "templates", "brief", "layout.liquid"),
      '<article class="custom-brief-shell"><h1>{{ title }}</h1>{% region content %}</article>\n',
    );
    await writeFile(
      join(customBuiltin, "templates", "brief", "style.css"),
      ".custom-brief-shell { padding: 1rem; }\n",
    );

    const purePath = join(root, "pure.md");
    const pureOut = join(root, "pure.html");
    await writeFile(
      purePath,
      '---\ntitle: "Custom Builtin"\nlang: en\n---\n\nHello pure-data builtin override.\n',
    );
    const res = await buildReport({
      entryPath: purePath,
      outputPath: pureOut,
      projectRoot: root,
      builtinAssetsDir: customBuiltin,
    });
    expect(res.guard.ok).toBe(true);
    const html = await readFile(pureOut, "utf8");
    expect(html).toContain('class="custom-brief-shell"');
    expect(html).toContain("theme=@custom/editorial@0.1.0");
    expect(html).toContain("template=@custom/brief@0.1.0");
  });
});

describe("startDevServer", () => {
  it("serves the auto-generated bilingual showcase on / without /__playground iframe shell", async () => {
    const handle = await startDevServer({
      projectRoot: root,
      userConfigDir: join(root, "no-user-config"),
    });
    try {
      expect(handle.workbenchEnabled).toBe(true);
      const report = await fetch(handle.url);
      expect(report.status).toBe(200);
      const reportHtml = await report.text();
      expect(reportHtml).toContain("lr-prose");
      expect(reportHtml).toContain('data-lang-pane="zh"');
      expect(reportHtml).toContain('data-lang-pane="en"');
      expect(reportHtml).not.toContain("<iframe");
      const removedShell = await fetch(`${handle.url}__playground`);
      expect(removedShell.status).toBe(404);
    } finally {
      await handle.stop();
    }
    await expect(fetch(handle.url)).rejects.toThrow();
  }, 180_000);
});
