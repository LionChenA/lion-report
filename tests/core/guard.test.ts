import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { guardSingleFile, inspectSingleFileHtml } from "../../src/core/guard/index.ts";
import type { Diagnostic } from "../../src/core/types.ts";

const VALID_STYLE =
  "<style>:root { --color-background: #ffffff; } body { background: var(--color-background); }</style>";
const THEME_SCRIPT =
  '<script data-lr-script="theme-toggle">document.documentElement.dataset.theme = "dark";</script>';
const LANG_SCRIPT =
  '<script data-lr-script="lang-toggle">document.documentElement.lang = "en";</script>';
const ESCAPED_CODE =
  '<pre><code>&lt;script src="https://evil.com/tracker.js"&gt;&lt;/script&gt;\n&lt;iframe src="/"&gt;&lt;/iframe&gt;</code></pre>';
const GUARD_CODE = "single-file-guard-failed";

interface HtmlOptions {
  readonly style?: string | undefined;
  readonly scripts?: readonly string[] | undefined;
  readonly extraBody?: string | undefined;
}

function reportHtml(options: HtmlOptions = {}): string {
  return [
    "<!DOCTYPE html>",
    '<html lang="zh">',
    "<head>",
    '<meta charset="utf-8">',
    "<title>季度报告</title>",
    options.style ?? VALID_STYLE,
    "</head>",
    '<body class="report" data-astro-cid-xyz123>',
    "<h1>报告</h1>",
    ESCAPED_CODE,
    '<a href="https://example.com/source">外部链接</a>',
    '<a href="#section-2">内部锚点</a>',
    '<img src="data:image/png;base64,iVBORw0KGgo=" alt="chart">',
    options.extraBody ?? "",
    ...(options.scripts ?? [THEME_SCRIPT]),
    "</body>",
    "</html>",
  ].join("\n");
}

function expectGuardFailure(diagnostics: readonly Diagnostic[]): void {
  expect(diagnostics.length).toBeGreaterThan(0);
  for (const diagnostic of diagnostics) {
    expect(diagnostic.code).toBe(GUARD_CODE);
    expect(diagnostic.severity).toBe("error");
    expect(typeof diagnostic.hint === "string" && diagnostic.hint.length > 0).toBe(true);
  }
}

function failing(
  diagnostics: readonly Diagnostic[],
  tag: string,
  messagePart?: string,
): Diagnostic | undefined {
  return diagnostics.find(
    (d) => d.tag === tag && (messagePart === undefined || d.message.includes(messagePart)),
  );
}

async function makeOutDir(files: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "lr-guard-"));
  for (const [rel, content] of Object.entries(files)) {
    const path = join(dir, rel);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content, "utf8");
  }
  return dir;
}

async function cleanup(...dirs: string[]): Promise<void> {
  await Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true })));
}

describe("inspectSingleFileHtml", () => {
  it("passes a valid bilingual single file with escaped code prose and static Astro scopes", () => {
    expect(inspectSingleFileHtml(reportHtml({ scripts: [THEME_SCRIPT, LANG_SCRIPT] }))).toEqual([]);
  });

  it("allows escaped &lt;script src&gt;/&lt;iframe&gt; prose in <pre><code> but fails a real <script src>", () => {
    expect(inspectSingleFileHtml(reportHtml())).toEqual([]);
    const realTag = '<pre><code><script src="https://evil.com/x.js"></script></code></pre>';
    const diagnostics = inspectSingleFileHtml(reportHtml({ extraBody: realTag }));
    expectGuardFailure(diagnostics);
    expect(failing(diagnostics, "external-fetch", "<script src>")).toBeDefined();
  });

  it("fails on an external <script src>", () => {
    const diagnostics = inspectSingleFileHtml(
      reportHtml({ extraBody: '<script src="https://cdn.example.com/a.js"></script>' }),
    );
    expectGuardFailure(diagnostics);
    expect(failing(diagnostics, "external-fetch")).toBeDefined();
  });

  it("fails on <link rel=stylesheet/icon/preload>", () => {
    for (const tag of [
      '<link rel="stylesheet" href="https://cdn.example.com/x.css">',
      '<link rel="icon" href="/favicon.ico">',
      '<link rel="preload" href="https://cdn.example.com/f.woff2" as="font">',
    ]) {
      const diagnostics = inspectSingleFileHtml(reportHtml({ extraBody: tag }));
      expectGuardFailure(diagnostics);
      expect(failing(diagnostics, "external-fetch", "link")).toBeDefined();
    }
  });

  it("fails on CSS @import inside <style>", () => {
    const style =
      '<style>@import url("https://cdn.example.com/x.css"); :root { --color-background: #fff; }</style>';
    const diagnostics = inspectSingleFileHtml(reportHtml({ style }));
    expectGuardFailure(diagnostics);
    expect(failing(diagnostics, "external-fetch", "@import")).toBeDefined();
  });

  it("fails on url(https://...) in a style attribute", () => {
    const extra = '<div style="background-image: url(https://cdn.example.com/bg.png)">x</div>';
    const diagnostics = inspectSingleFileHtml(reportHtml({ extraBody: extra }));
    expectGuardFailure(diagnostics);
    expect(failing(diagnostics, "external-fetch", "url(")).toBeDefined();
  });

  it("fails on external srcset and root-relative src", () => {
    const extra =
      '<img src="data:image/png;base64,iVBOR" srcset="https://cdn.example.com/a.png 2x"><video src="/clip.mp4"></video>';
    const diagnostics = inspectSingleFileHtml(reportHtml({ extraBody: extra }));
    expectGuardFailure(diagnostics);
    expect(failing(diagnostics, "external-fetch", "srcset")).toBeDefined();
    expect(failing(diagnostics, "external-fetch", "video")).toBeDefined();
  });

  it("fails on <astro-island>, <script type=module>, data-astro hydration, but allows data-astro-cid-*", () => {
    const cidOnly = inspectSingleFileHtml(
      reportHtml({ extraBody: "<div data-astro-cid-abc>ok</div>" }),
    );
    expect(cidOnly).toEqual([]);
    const island = inspectSingleFileHtml(
      reportHtml({ extraBody: '<astro-island uid="z1">x</astro-island>' }),
    );
    expectGuardFailure(island);
    expect(failing(island, "framework-island", "astro-island")).toBeDefined();
    const moduleScript = inspectSingleFileHtml(
      reportHtml({ scripts: ['<script type="module">console.log(1)</script>'] }),
    );
    expectGuardFailure(moduleScript);
    expect(failing(moduleScript, "framework-island", "module")).toBeDefined();
    const hydration = inspectSingleFileHtml(
      reportHtml({ extraBody: '<div data-astro-exec="1">x</div>' }),
    );
    expectGuardFailure(hydration);
    expect(failing(hydration, "framework-island", "data-astro-exec")).toBeDefined();
  });

  it("fails on unmarked inline scripts, >2 scripts, duplicate roles, and missing --color-background", () => {
    const unmarked = inspectSingleFileHtml(reportHtml({ scripts: ["<script>alert(1)</script>"] }));
    expectGuardFailure(unmarked);
    expect(failing(unmarked, "inline-budget", "unmarked")).toBeDefined();
    const tooMany = inspectSingleFileHtml(
      reportHtml({ scripts: [THEME_SCRIPT, LANG_SCRIPT, "<script>alert(1)</script>"] }),
    );
    expectGuardFailure(tooMany);
    expect(failing(tooMany, "inline-budget", "exceed the budget")).toBeDefined();
    const duplicate = inspectSingleFileHtml(reportHtml({ scripts: [THEME_SCRIPT, THEME_SCRIPT] }));
    expectGuardFailure(duplicate);
    expect(failing(duplicate, "inline-budget", "duplicate")).toBeDefined();
    const noToken = inspectSingleFileHtml(
      reportHtml({ style: "<style>body { color: red; }</style>" }),
    );
    expectGuardFailure(noToken);
    expect(failing(noToken, "inline-budget", "--color-background")).toBeDefined();
  });

  it("fails on non-data img src, <iframe>, and data-lr-playground", () => {
    const img = inspectSingleFileHtml(reportHtml({ extraBody: '<img src="foo.png" alt="x">' }));
    expectGuardFailure(img);
    expect(failing(img, "media-shell", "img")).toBeDefined();
    const iframe = inspectSingleFileHtml(reportHtml({ extraBody: '<iframe src="/"></iframe>' }));
    expectGuardFailure(iframe);
    expect(failing(iframe, "media-shell", "iframe")).toBeDefined();
    const playground = inspectSingleFileHtml(
      reportHtml({ extraBody: "<div data-lr-playground></div>" }),
    );
    expectGuardFailure(playground);
    expect(failing(playground, "media-shell", "data-lr-playground")).toBeDefined();
  });
});

describe("guardSingleFile", () => {
  it("passes a clean outDir with exactly one index.html", async () => {
    const dir = await makeOutDir({
      "index.html": reportHtml({ scripts: [THEME_SCRIPT, LANG_SCRIPT] }),
    });
    const result = await guardSingleFile(dir);
    expect(result.ok).toBe(true);
    expect(result.diagnostics).toEqual([]);
    expect(result.htmlPath).toBe(join(dir, "index.html"));
    expect(typeof result.bytes === "number" && result.bytes > 0).toBe(true);
    await cleanup(dir);
  });

  it("fails on companion files in nested directories", async () => {
    const dir = await makeOutDir({
      "index.html": reportHtml(),
      "_astro/app.js": "console.log(1);",
    });
    const result = await guardSingleFile(dir);
    expect(result.ok).toBe(false);
    expectGuardFailure(result.diagnostics);
    expect(failing(result.diagnostics, "inventory", "_astro/app.js")).toBeDefined();
    await cleanup(dir);
  });

  it("fails when index.html is missing", async () => {
    const dir = await makeOutDir({ "notes.txt": "hi" });
    const result = await guardSingleFile(dir);
    expect(result.ok).toBe(false);
    expect(result.htmlPath).toBeUndefined();
    expect(result.bytes).toBeUndefined();
    expect(failing(result.diagnostics, "inventory")).toBeDefined();
    await cleanup(dir);
  });

  it("copies the failed artifact to keepFailedPath only when requested", async () => {
    const dir = await makeOutDir({ "index.html": "<style>body { color: red; }</style>" });
    const keepDir = await mkdtemp(join(tmpdir(), "lr-guard-keep-"));
    const keepPath = join(keepDir, "nested", "failed.html");
    const neverPath = join(keepDir, "never.html");
    const kept = await guardSingleFile(dir, { keepFailedPath: keepPath });
    expect(kept.ok).toBe(false);
    expect(existsSync(keepPath)).toBe(true);
    expect(await readFile(keepPath, "utf8")).toBe(await readFile(join(dir, "index.html"), "utf8"));
    const omitted = await guardSingleFile(dir);
    expect(omitted.ok).toBe(false);
    expect(existsSync(neverPath)).toBe(false);
    await cleanup(dir, keepDir);
  });
});
