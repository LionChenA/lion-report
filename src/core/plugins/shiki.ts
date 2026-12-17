import type { Diagnostic } from "../types.ts";
import type { CodeBlockRenderInput, CodeBlockRenderOutput, CodeBlockRenderer } from "./types.ts";

/**
 * Exact 25 curated languages from `D-05` / `R-02` mapped to their `@shikijs/langs-precompiled`
 * module stem (`shellscript` for shell/bash, `regexp` for regex/regexp).
 */
export const CURATED_SHIKI_MODULE_IDS = [
  "typescript",
  "tsx",
  "javascript",
  "jsx",
  "json",
  "yaml",
  "toml",
  "markdown",
  "mdx",
  "shellscript",
  "python",
  "rust",
  "go",
  "java",
  "c",
  "cpp",
  "sql",
  "html",
  "css",
  "dockerfile",
  "diff",
  "graphql",
  "regexp",
  "xml",
] as const;

export type CuratedShikiModuleId = (typeof CURATED_SHIKI_MODULE_IDS)[number];

/** Canonical language and common alias table (includes `bash` + `shell` covering all 25 curated entries). */
export const SHIKI_LANG_ALIAS_TO_MODULE: Readonly<Record<string, CuratedShikiModuleId>> = {
  ts: "typescript",
  typescript: "typescript",
  tsx: "tsx",
  js: "javascript",
  javascript: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "jsx",
  json: "json",
  jsonc: "json",
  yaml: "yaml",
  yml: "yaml",
  toml: "toml",
  md: "markdown",
  markdown: "markdown",
  mdx: "mdx",
  bash: "shellscript",
  sh: "shellscript",
  shell: "shellscript",
  shellscript: "shellscript",
  zsh: "shellscript",
  py: "python",
  python: "python",
  rs: "rust",
  rust: "rust",
  go: "go",
  golang: "go",
  java: "java",
  c: "c",
  h: "c",
  cpp: "cpp",
  "c++": "cpp",
  cxx: "cpp",
  hpp: "cpp",
  sql: "sql",
  html: "html",
  htm: "html",
  css: "css",
  docker: "dockerfile",
  dockerfile: "dockerfile",
  diff: "diff",
  patch: "diff",
  graphql: "graphql",
  gql: "graphql",
  regex: "regexp",
  regexp: "regexp",
  xml: "xml",
  svg: "xml",
};

const LANG_IMPORTERS: Readonly<Record<CuratedShikiModuleId, () => Promise<{ default: unknown }>>> =
  {
    typescript: () => import("@shikijs/langs-precompiled/typescript"),
    tsx: () => import("@shikijs/langs-precompiled/tsx"),
    javascript: () => import("@shikijs/langs-precompiled/javascript"),
    jsx: () => import("@shikijs/langs-precompiled/jsx"),
    json: () => import("@shikijs/langs-precompiled/json"),
    yaml: () => import("@shikijs/langs-precompiled/yaml"),
    toml: () => import("@shikijs/langs-precompiled/toml"),
    markdown: () => import("@shikijs/langs-precompiled/markdown"),
    mdx: () => import("@shikijs/langs-precompiled/mdx"),
    shellscript: () => import("@shikijs/langs-precompiled/shellscript"),
    python: () => import("@shikijs/langs-precompiled/python"),
    rust: () => import("@shikijs/langs-precompiled/rust"),
    go: () => import("@shikijs/langs-precompiled/go"),
    java: () => import("@shikijs/langs-precompiled/java"),
    c: () => import("@shikijs/langs-precompiled/c"),
    cpp: () => import("@shikijs/langs-precompiled/cpp"),
    sql: () => import("@shikijs/langs-precompiled/sql"),
    html: () => import("@shikijs/langs-precompiled/html"),
    css: () => import("@shikijs/langs-precompiled/css"),
    dockerfile: () => import("@shikijs/langs-precompiled/dockerfile"),
    diff: () => import("@shikijs/langs-precompiled/diff"),
    graphql: () => import("@shikijs/langs-precompiled/graphql"),
    regexp: () => import("@shikijs/langs-precompiled/regexp"),
    xml: () => import("@shikijs/langs-precompiled/xml"),
  };

/** Dual-theme CSS binding Shiki `--shiki-dark` tokens seamlessly to `html[data-theme]` & `prefers-color-scheme`. */
export const SHIKI_DUAL_THEME_CSS = [
  ".lr-code-block { position: relative; margin: var(--spacing-md, 1rem) 0; border: 1px solid var(--color-border); border-radius: var(--rounded-md, 8px); background: var(--color-card); overflow: hidden; }",
  ".lr-code-header { display: flex; align-items: center; justify-content: space-between; padding: 0.35rem 0.75rem; border-bottom: 1px solid var(--color-border); background: var(--color-muted); font-family: var(--font-mono, monospace); font-size: 0.75rem; color: var(--color-muted-foreground); }",
  ".lr-copy-btn { appearance: none; border: 1px solid var(--color-border); border-radius: var(--rounded-sm, 4px); background: var(--color-card); color: var(--color-foreground); font-family: inherit; font-size: 0.75rem; padding: 0.15rem 0.5rem; cursor: pointer; }",
  ".lr-code-block pre { margin: 0; padding: 0.85rem 1rem; overflow-x: auto; font-family: var(--font-mono, monospace); font-size: var(--text-mono-size, 0.875rem); line-height: var(--text-mono-leading, 1.55); background: transparent !important; }",
  "@media screen { html[data-theme='dark'] .shiki, html[data-theme='dark'] .shiki span { color: var(--shiki-dark) !important; background-color: transparent !important; } }",
  "@media screen and (prefers-color-scheme: dark) { html:not([data-theme='light']) .shiki, html:not([data-theme='light']) .shiki span { color: var(--shiki-dark) !important; background-color: transparent !important; } }",
  "@media print { html[data-print-force-light='false'][data-theme='dark'] .shiki, html[data-print-force-light='false'][data-theme='dark'] .shiki span { color: var(--shiki-dark) !important; background-color: transparent !important; } }",
  "@media print and (prefers-color-scheme: dark) { html[data-print-force-light='false']:not([data-theme='light']) .shiki, html[data-print-force-light='false']:not([data-theme='light']) .shiki span { color: var(--shiki-dark) !important; background-color: transparent !important; } }",
].join("\n");

function escapeHtml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function resolveCuratedShikiLanguage(rawLang: string): CuratedShikiModuleId | undefined {
  const normalized = rawLang.trim().toLowerCase();
  if (
    normalized.length === 0 ||
    normalized === "text" ||
    normalized === "plaintext" ||
    normalized === "txt"
  ) {
    return undefined;
  }
  return SHIKI_LANG_ALIAS_TO_MODULE[normalized];
}

export function isPlainTextCodeFence(rawLang: string): boolean {
  const normalized = rawLang.trim().toLowerCase();
  return (
    normalized.length === 0 ||
    normalized === "text" ||
    normalized === "plaintext" ||
    normalized === "txt" ||
    normalized === "plain"
  );
}

interface MinimalShikiHighlighter {
  loadLanguage(...langs: readonly unknown[]): Promise<void>;
  getLoadedLanguages(): string[];
  codeToHtml(code: string, options: Record<string, unknown>): string;
}

let sharedHighlighterPromise: Promise<MinimalShikiHighlighter> | undefined;
const loadedLangModules = new Set<CuratedShikiModuleId>();

async function getOrCreateHighlighter(): Promise<MinimalShikiHighlighter> {
  if (sharedHighlighterPromise === undefined) {
    sharedHighlighterPromise = (async () => {
      const [{ createHighlighterCore }, { createJavaScriptRegexEngine }, lightTheme, darkTheme] =
        await Promise.all([
          import("@shikijs/core"),
          import("@shikijs/engine-javascript"),
          import("@shikijs/themes/github-light-default"),
          import("@shikijs/themes/github-dark-default"),
        ]);

      const instance = await createHighlighterCore({
        themes: [lightTheme.default, darkTheme.default],
        langs: [],
        engine: createJavaScriptRegexEngine(),
      });
      return instance as unknown as MinimalShikiHighlighter;
    })();
  }
  return sharedHighlighterPromise;
}

async function ensureLanguageLoaded(
  highlighter: MinimalShikiHighlighter,
  modId: CuratedShikiModuleId,
): Promise<void> {
  if (loadedLangModules.has(modId)) {
    return;
  }
  const mod = await LANG_IMPORTERS[modId]();
  await highlighter.loadLanguage(mod.default);
  loadedLangModules.add(modId);
}

function wrapCodeBlockChrome(options: {
  readonly displayLang: string;
  readonly innerPreHtml: string;
  readonly copyLabel: string;
  readonly copiedLabel: string;
}): string {
  const langLabel = options.displayLang.length > 0 ? escapeHtml(options.displayLang) : "text";
  const copyAttr = escapeHtml(options.copyLabel);
  const copiedAttr = escapeHtml(options.copiedLabel);
  return `<div class="lr-code-block"><div class="lr-code-header"><span class="lr-code-lang">${langLabel}</span><button type="button" class="lr-copy-btn" data-lr-behavior="copy-code" data-lr-label-copy="${copyAttr}" data-lr-label-copied="${copiedAttr}" aria-label="${copyAttr}">${copyAttr}</button></div>${options.innerPreHtml}</div>`;
}

export function renderPlainCodeBlockFallback(input: CodeBlockRenderInput): CodeBlockRenderOutput {
  const rawLang = input.lang.trim();
  const classAttr =
    rawLang.length > 0 ? ` class="language-${escapeHtml(rawLang.toLowerCase())}"` : "";
  const preHtml = `<pre><code${classAttr}>${escapeHtml(input.code)}</code></pre>`;
  const diagnostics: Diagnostic[] = isPlainTextCodeFence(rawLang)
    ? []
    : [
        {
          severity: "warning",
          code: "shiki-lang-unlisted",
          message: `Code fence language "${rawLang}" is not in the 25 built-in Shiki languages; rendered as plain text.`,
          hint: "Install and enable @lion-report/plugin-shiki-full in .lion-report/config.json if highlighting for this language is needed.",
        },
      ];

  return {
    html: wrapCodeBlockChrome({
      displayLang: rawLang,
      innerPreHtml: preHtml,
      copyLabel: input.copyLabel,
      copiedLabel: input.copiedLabel,
    }),
    css: SHIKI_DUAL_THEME_CSS,
    diagnostics,
    behaviors: ["copy-code"],
  };
}

/**
 * Creates the built-in pure-JS Shiki `CodeBlockRenderer` (priority `0`, `languages: "*"`).
 * - Zero `@shikijs/*` modules are imported until `render()` is actually called on a curated language.
 * - `supportsLanguage(lang)` executes synchronously in `O(1)` for `lion-report check`.
 */
export function createShikiCodeBlockRenderer(): CodeBlockRenderer {
  return {
    id: "lion-report:builtin-shiki",
    priority: 0,
    languages: "*",
    supportsLanguage(lang: string): boolean {
      return isPlainTextCodeFence(lang) || resolveCuratedShikiLanguage(lang) !== undefined;
    },
    async render(input: CodeBlockRenderInput): Promise<CodeBlockRenderOutput> {
      const modId = resolveCuratedShikiLanguage(input.lang);
      if (modId === undefined) {
        return renderPlainCodeBlockFallback(input);
      }

      const highlighter = await getOrCreateHighlighter();
      await ensureLanguageLoaded(highlighter, modId);

      const highlightedPre = highlighter.codeToHtml(input.code, {
        lang: modId,
        themes: {
          light: "github-light-default",
          dark: "github-dark-default",
        },
        defaultColor: "light",
      });

      return {
        html: wrapCodeBlockChrome({
          displayLang: input.lang.trim(),
          innerPreHtml: highlightedPre,
          copyLabel: input.copyLabel,
          copiedLabel: input.copiedLabel,
        }),
        css: SHIKI_DUAL_THEME_CSS,
        behaviors: ["copy-code"],
      };
    },
  };
}
