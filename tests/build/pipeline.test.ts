import { beforeEach, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildReport, checkReport, startDevServer } from "../../src/core/build/index.ts";

const PNG_1PX =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const SVG_FIXTURE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" fill="#1D4058"/><text x="10" y="45" font-size="14" fill="#F8F6F1">pipeline</text></svg>';

const TEMPLATE_ASTRO = `---
const { frontmatter, themeToggle = true, bilingual = false } = Astro.props;
---
<article class="lr-report">
  <header class="lr-header">
    <h1 class="lr-title">{frontmatter.title}</h1>
    {bilingual && <button type="button" class="lr-btn-toggle" data-lr-action="toggle-lang">中 / EN</button>}
    {themeToggle && <button type="button" class="lr-btn-toggle" data-lr-action="toggle-theme">Theme</button>}
  </header>
  <main class="lr-prose"><slot /></main>
</article>
`;

const COMPONENTS: Record<string, string> = {
  Callout:
    'const { tone = "info", title } = Astro.props;\n<aside class="lr-callout" data-tone={tone}>{title && <strong>{title}</strong>}<slot /></aside>',
  KpiGrid:
    'const { items } = Astro.props;\n<div class="kpi-grid">{items.map((item) => <div class="kpi-item"><span class="kpi-label">{item.label}</span><span class="kpi-value">{item.value}</span></div>)}</div>',
  Compare:
    'const { caption } = Astro.props;\n<div class="lr-compare">{caption && <p class="lr-compare-caption">{caption}</p>}<slot /></div>',
  Timeline:
    'const { items } = Astro.props;\n<ol class="lr-timeline">{items.map((item) => <li data-status={item.status}><time>{item.date}</time> {item.title}</li>)}</ol>',
  Decision:
    'const { title, status } = Astro.props;\n<section class="lr-decision" data-status={status}><h3>{title}</h3><slot /></section>',
  Figure:
    'const { src, alt, caption } = Astro.props;\n<figure class="lr-figure"><img src={src} alt={alt} />{caption && <figcaption>{caption}</figcaption>}</figure>',
  Badge:
    'const { tone = "neutral" } = Astro.props;\n<span class="lr-badge" data-tone={tone}><slot /></span>',
};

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

成本预算 {n} 个单位,超出需审批。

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
let builtinDir: string;

async function writeComponent(name: string): Promise<void> {
  const dir = join(builtinDir, "components", name);
  await mkdir(dir, { recursive: true });
  const source = COMPONENTS[name] ?? "";
  const splitAt = source.indexOf("\n");
  const propsLine = source.slice(0, splitAt);
  const markup = source.slice(splitAt + 1);
  await writeFile(
    join(dir, "manifest.json"),
    JSON.stringify({
      kind: "component",
      schemaVersion: 1,
      name,
      version: "0.1.0",
      description: `${name} fixture`,
      entry: `${name}.astro`,
    }),
  );
  await writeFile(join(dir, `${name}.astro`), `---\n${propsLine}\n---\n${markup}\n`);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "lr-build-test-"));
  builtinDir = join(root, "builtin");
  await mkdir(join(builtinDir, "templates", "brief"), { recursive: true });
  await writeFile(
    join(builtinDir, "templates", "brief", "manifest.json"),
    JSON.stringify({
      kind: "template",
      schemaVersion: 1,
      name: "brief",
      version: "0.1.0",
      description: "brief fixture",
      entry: "Template.astro",
      defaultToc: false,
    }),
  );
  await writeFile(join(builtinDir, "templates", "brief", "Template.astro"), TEMPLATE_ASTRO);
  for (const name of Object.keys(COMPONENTS)) await writeComponent(name);
  await writeFile(join(root, "report.md"), REPORT_MD);
  await writeFile(join(root, "report-alt.md"), REPORT_ALT_MD);
  await writeFile(join(root, "report-bad.md"), REPORT_BAD_MD);
  await writeFile(join(root, "diagram.svg"), SVG_FIXTURE);
  await writeFile(join(root, "dot.png"), Buffer.from(PNG_1PX, "base64"));
});

const baseOptions = () => ({
  builtinAssetsDir: builtinDir,
  projectRoot: root,
  userConfigDir: join(root, "no-user-config"),
});

describe("checkReport", () => {
  it("passes fast preflight with inlined media and builtin theme fallback", async () => {
    const result = await checkReport({ entryPath: join(root, "report.md"), ...baseOptions() });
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
      checkReport({ entryPath: join(root, "report-bad.md"), ...baseOptions() }),
    ).rejects.toMatchObject({ code: "safe-mdx-gate-failed", exitCode: 1 });
  });

  it("maps missing input to exitCode 2", async () => {
    await expect(
      checkReport({ entryPath: join(root, "missing.md"), ...baseOptions() }),
    ).rejects.toMatchObject({ code: "input-not-found", exitCode: 2 });
  });
});

describe("buildReport", () => {
  it("produces a single-file html with both media forms inlined and zero residue", async () => {
    const result = await buildReport({ entryPath: join(root, "report.md"), ...baseOptions() });
    expect(result.outputPath).toBe(join(root, "report.html"));
    const html = await readFile(result.outputPath, "utf8");
    expect(html).toContain("data:image/svg+xml;base64,");
    expect(html).toContain("data:image/png;base64,");
    expect(html).toContain('id="方法与数据"');
    expect(result.bytes).toBeGreaterThan(1000);
    const residue = (await readdir(root)).filter((name) => name !== "builtin");
    expect(residue.sort()).toEqual([
      "diagram.svg",
      "dot.png",
      "report-alt.md",
      "report-bad.md",
      "report.html",
      "report.md",
    ]);
  }, 180_000);

  it("rejects -o - with exitCode 2", async () => {
    await expect(
      buildReport({ entryPath: join(root, "report.md"), outputPath: "-", ...baseOptions() }),
    ).rejects.toMatchObject({ code: "invalid-output-path", exitCode: 2 });
  });

  it("emits bilingual panes, prefixed heading ids, and exactly 2 controlled scripts", async () => {
    const result = await buildReport({
      entryPath: join(root, "report.md"),
      altPath: join(root, "report-alt.md"),
      ...baseOptions(),
    });
    const html = await readFile(result.outputPath, "utf8");
    expect(html).toContain('data-lang-pane="zh"');
    expect(html).toContain('data-lang-pane="en"');
    expect(html).toContain('id="zh-');
    expect(html).toContain('id="en-');
    const scripts = [...html.matchAll(/data-lr-script="([^"]+)"/g)].map((match) => match[1]);
    expect(scripts.sort()).toEqual(["lang-toggle", "theme-toggle"]);
  }, 180_000);
});

describe("startDevServer", () => {
  it("serves the kitchen-sink report on / and the playground shell on /__playground", async () => {
    const handle = await startDevServer({ ...baseOptions() });
    try {
      const report = await fetch(handle.url);
      expect(report.status).toBe(200);
      const reportHtml = await report.text();
      expect(reportHtml).toContain("lr-prose");
      expect(reportHtml).not.toContain("<iframe");
      const playground = await fetch(handle.playgroundUrl);
      expect(playground.status).toBe(200);
      const playgroundHtml = await playground.text();
      expect(playgroundHtml).toContain("<iframe");
      const post = await fetch(`${handle.url}__playground/api/state`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ lang: "en", theme: "technical" }),
      });
      expect(post.status).toBe(200);
      await expect(post.json()).resolves.toMatchObject({
        ok: true,
        state: { lang: "en", theme: "technical" },
      });
      const switchedHtml = await (await fetch(handle.url)).text();
      expect(switchedHtml).toContain("#F6F8FA");
    } finally {
      await handle.stop();
    }
    await expect(fetch(handle.url)).rejects.toThrow();
  }, 180_000);
});
