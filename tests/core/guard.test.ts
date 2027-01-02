import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { guardSingleFile, inspectSingleFileHtml } from "../../src/core/guard/index.ts";
import { computeCspScriptSha256 } from "../../src/core/render/behaviors.ts";
import { buildMandatoryCspPolicy } from "../../src/core/render/html-document.ts";
import type { Diagnostic } from "../../src/core/types.ts";

const VALID_STYLE =
  "<style>:root { --color-background: #ffffff; } body { background: var(--color-background); }</style>";
const THEME_BODY = 'document.documentElement.dataset.theme = "dark";';
const LANG_BODY = 'document.documentElement.lang = "en";';
const COPY_BODY = "void 0;";
const TABS_BODY = "void 1;";
const SORT_BODY = "void 2;";

const THEME_SCRIPT = `<script data-lr-behavior-script="theme-toggle">${THEME_BODY}</script>`;
const LANG_SCRIPT = `<script data-lr-behavior-script="lang-toggle">${LANG_BODY}</script>`;
const COPY_SCRIPT = `<script data-lr-behavior-script="copy-code">${COPY_BODY}</script>`;
const TABS_SCRIPT = `<script data-lr-behavior-script="tabs">${TABS_BODY}</script>`;
const SORT_SCRIPT = `<script data-lr-behavior-script="sort-table">${SORT_BODY}</script>`;

const ESCAPED_CODE =
  '<pre><code>&lt;script src="https://evil.com/tracker.js"&gt;&lt;/script&gt;\n&lt;iframe src="/"&gt;&lt;/iframe&gt;</code></pre>';
const GUARD_CODE = "single-file-guard-failed";

interface HtmlOptions {
  readonly style?: string | undefined;
  readonly scripts?:
    | readonly { readonly tag: string; readonly body?: string | undefined }[]
    | undefined;
  readonly cspOverride?: string | null | undefined;
  readonly extraBody?: string | undefined;
}

function reportHtml(options: HtmlOptions = {}): string {
  const scriptEntries = options.scripts ?? [{ tag: THEME_SCRIPT, body: THEME_BODY }];
  const hashes = scriptEntries
    .filter((s) => s.body !== undefined)
    .map((s) => computeCspScriptSha256(s.body ?? ""));
  const cspMeta =
    options.cspOverride === null
      ? ""
      : `<meta http-equiv="Content-Security-Policy" content="${options.cspOverride ?? buildMandatoryCspPolicy({ scriptHashes: hashes })}">`;

  return [
    "<!DOCTYPE html>",
    '<html lang="zh">',
    "<head>",
    '<meta charset="utf-8">',
    cspMeta,
    "<title>季度报告</title>",
    options.style ?? VALID_STYLE,
    "</head>",
    '<body class="report">',
    "<h1>报告</h1>",
    ESCAPED_CODE,
    '<a href="https://example.com/source">外部链接</a>',
    '<a href="mailto:team@example.com">邮件</a>',
    '<a href="vscode://file/Users/lion/report.mdx">VS Code</a>',
    '<a href="obsidian://open?vault=notes">Obsidian</a>',
    '<a href="#section-2">内部锚点</a>',
    '<img src="data:image/png;base64,iVBORw0KGgo=" alt="chart">',
    '<svg viewBox="0 0 10 10"><defs><linearGradient id="g1"/></defs><rect width="10" height="10" fill="url(#g1)"/><use href="#g1"/></svg>',
    options.extraBody ?? "",
    ...scriptEntries.map((s) => s.tag),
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

describe("inspectSingleFileHtml (parse5 + PostCSS + SHA-256 CSP + deep SVG)", () => {
  it("passes 0-script ('none') and up-to-5-script CSP-locked documents with safe links and internal SVG #fragments", () => {
    expect(inspectSingleFileHtml(reportHtml({ scripts: [] }))).toEqual([]);
    expect(
      inspectSingleFileHtml(
        reportHtml({
          scripts: [
            { tag: THEME_SCRIPT, body: THEME_BODY },
            { tag: LANG_SCRIPT, body: LANG_BODY },
            { tag: COPY_SCRIPT, body: COPY_BODY },
            { tag: TABS_SCRIPT, body: TABS_BODY },
            { tag: SORT_SCRIPT, body: SORT_BODY },
          ],
        }),
      ),
    ).toEqual([]);
  });

  it("enforces mandatory <meta> CSP directives and exact 1-to-1 SHA-256 script hashes", () => {
    const missingCsp = inspectSingleFileHtml(reportHtml({ cspOverride: null }));
    expectGuardFailure(missingCsp);
    expect(failing(missingCsp, "csp", "Missing mandatory")).toBeDefined();

    const connectSelf = inspectSingleFileHtml(
      reportHtml({
        scripts: [],
        cspOverride: buildMandatoryCspPolicy({ scriptHashes: [], connectSrc: "'self'" }),
      }),
    );
    expectGuardFailure(connectSelf);
    expect(failing(connectSelf, "csp", "connect-src")).toBeDefined();

    const unsafeInline = inspectSingleFileHtml(
      reportHtml({
        cspOverride:
          "default-src 'none'; connect-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; object-src 'none';",
      }),
    );
    expectGuardFailure(unsafeInline);
    expect(failing(unsafeInline, "csp", "unsafe-inline")).toBeDefined();

    const hashMismatch = inspectSingleFileHtml(
      reportHtml({
        scripts: [{ tag: THEME_SCRIPT, body: "tampered_hash_input" }],
      }),
    );
    expectGuardFailure(hashMismatch);
    expect(failing(hashMismatch, "csp", "does not match")).toBeDefined();
  });

  it("allows escaped &lt;script src&gt;/&lt;iframe&gt; prose in <pre><code> via parse5 AST but fails a real <script src>", () => {
    expect(inspectSingleFileHtml(reportHtml())).toEqual([]);
    const realTag = '<pre><code><script src="https://evil.com/x.js"></script></code></pre>';
    const diagnostics = inspectSingleFileHtml(reportHtml({ extraBody: realTag }));
    expectGuardFailure(diagnostics);
    expect(failing(diagnostics, "external-fetch", "<script src>")).toBeDefined();
  });

  it("fails on <link rel=stylesheet/icon/preload>, CSS @import, and disallowed CSS url(...) targets while allowing data:font/woff2;base64", () => {
    const woff2Ok = inspectSingleFileHtml(
      reportHtml({
        style:
          '<style>:root { --color-background: #fff; } @font-face { font-family: K; src: url("data:font/woff2;base64,AAAA") format("woff2"); }</style>',
      }),
    );
    expect(woff2Ok).toEqual([]);

    for (const tag of [
      '<link rel="stylesheet" href="https://cdn.example.com/x.css">',
      '<link rel="icon" href="/favicon.ico">',
      '<link rel="preload" href="https://cdn.example.com/f.woff2" as="font">',
    ]) {
      const diagnostics = inspectSingleFileHtml(reportHtml({ extraBody: tag }));
      expectGuardFailure(diagnostics);
      expect(failing(diagnostics, "external-fetch", "link")).toBeDefined();
    }

    const importCss = inspectSingleFileHtml(
      reportHtml({
        style:
          '<style>@import url("https://cdn.example.com/x.css"); :root { --color-background: #fff; }</style>',
      }),
    );
    expectGuardFailure(importCss);
    expect(failing(importCss, "external-fetch", "@import")).toBeDefined();

    const styleAttrUrl = inspectSingleFileHtml(
      reportHtml({
        extraBody: '<div style="background-image: url(https://cdn.example.com/bg.png)">x</div>',
      }),
    );
    expectGuardFailure(styleAttrUrl);
    expect(failing(styleAttrUrl, "external-fetch", "url(")).toBeDefined();
  });

  it("rejects unsafe <a href> schemes (javascript:, data:, blob:, vbscript:) and on* inline event handlers", () => {
    for (const badHref of [
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "blob:https://evil.test/123",
      "vbscript:msgbox(1)",
    ]) {
      const diags = inspectSingleFileHtml(
        reportHtml({ extraBody: `<a href="${badHref}">click</a>` }),
      );
      expectGuardFailure(diags);
      expect(failing(diags, "media-shell", "scheme")).toBeDefined();
    }

    const inlineOn = inspectSingleFileHtml(
      reportHtml({ extraBody: '<button type="button" onclick="alert(1)">x</button>' }),
    );
    expectGuardFailure(inlineOn);
    expect(failing(inlineOn, "inline-budget", "onclick")).toBeDefined();
  });

  it("deeply inspects inline <svg> trees for <script>, <foreignObject>, external <use href>, and SVG presentation url(...)", () => {
    for (const [snippet, expectedTag] of [
      ["<svg><script>alert(1)</script></svg>", "svg-security"],
      ["<svg><foreignObject><div>x</div></foreignObject></svg>", "svg-security"],
      ['<svg><use href="https://evil.test/sprite.svg#icon"/></svg>', "svg-security"],
      ['<svg><image xlink:href="https://evil.test/a.png"/></svg>', "svg-security"],
      ['<svg><rect fill="url(https://evil.test/paint.svg#p)"/></svg>', "external-fetch"],
      [
        '<svg><style>.x { fill: url("https://evil.test/p.svg#x"); }</style></svg>',
        "external-fetch",
      ],
    ] as const) {
      const diags = inspectSingleFileHtml(reportHtml({ extraBody: snippet }));
      expectGuardFailure(diags);
      expect(failing(diags, expectedTag)).toBeDefined();
    }
  });

  it("fails on <lr-dev-workbench>, <astro-island>, <script type=module>, unmarked scripts, duplicate behaviors, non-data img, and <iframe>", () => {
    for (const [extraBody, expectedTag] of [
      ["<lr-dev-workbench></lr-dev-workbench>", "media-shell"],
      ['<astro-island uid="z1">x</astro-island>', "framework-island"],
      ['<img src="foo.png" alt="x">', "media-shell"],
      ['<iframe src="/"></iframe>', "media-shell"],
      ["<div data-lr-playground></div>", "media-shell"],
    ] as const) {
      const diags = inspectSingleFileHtml(reportHtml({ extraBody }));
      expectGuardFailure(diags);
      expect(failing(diags, expectedTag)).toBeDefined();
    }

    const unmarked = inspectSingleFileHtml(
      reportHtml({ scripts: [{ tag: "<script>alert(1)</script>" }] }),
    );
    expectGuardFailure(unmarked);
    expect(failing(unmarked, "inline-budget", "unmarked")).toBeDefined();

    const duplicate = inspectSingleFileHtml(
      reportHtml({
        scripts: [
          { tag: THEME_SCRIPT, body: THEME_BODY },
          { tag: THEME_SCRIPT, body: THEME_BODY },
        ],
      }),
    );
    expectGuardFailure(duplicate);
    expect(failing(duplicate, "inline-budget", "duplicate")).toBeDefined();
  });
});

describe("guardSingleFile", () => {
  it("passes a clean outDir with exactly one index.html", async () => {
    const dir = await makeOutDir({
      "index.html": reportHtml({
        scripts: [
          { tag: THEME_SCRIPT, body: THEME_BODY },
          { tag: LANG_SCRIPT, body: LANG_BODY },
        ],
      }),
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
      "_assets/app.js": "console.log(1);",
    });
    const result = await guardSingleFile(dir);
    expect(result.ok).toBe(false);
    expectGuardFailure(result.diagnostics);
    expect(failing(result.diagnostics, "inventory", "_assets/app.js")).toBeDefined();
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
