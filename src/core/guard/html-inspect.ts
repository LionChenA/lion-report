import type { Diagnostic } from "../types.ts";

export const GUARD_ERROR_CODE = "single-file-guard-failed";

const EXTERNAL_URL_PREFIXES: readonly string[] = ["http://", "https://", "//", "/"];
const FORBIDDEN_LINK_RELS: readonly string[] = ["stylesheet", "preload", "modulepreload", "icon"];
const ALLOWED_SCRIPT_ROLES: readonly string[] = ["theme-toggle", "lang-toggle"];
const MAX_SCRIPTS = 2;
const SCRIPT_BODY_RE = /<script([^>]*)>([\s\S]*?)(?:<\/script>|$)/gi;
const STYLE_BODY_RE = /<style([^>]*)>([\s\S]*?)(?:<\/style>|$)/gi;
const TAG_RE = /<([a-zA-Z][a-zA-Z0-9:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
const ATTR_RE = /([^\s=/<>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]*)))?/g;
const CSS_URL_RE = /\burl\(\s*(['"]?)([^'")]+)\1\s*\)/gi;
const TAG_EXTERNAL = "external-fetch";
const TAG_ISLAND = "framework-island";
const TAG_INLINE = "inline-budget";
const TAG_MEDIA = "media-shell";

interface ParsedTag {
  readonly name: string;
  readonly attrs: ReadonlyMap<string, string>;
}

function isExternalUrl(url: string): boolean {
  const candidate = url.trim();
  return EXTERNAL_URL_PREFIXES.some((prefix) => candidate.startsWith(prefix));
}

export function pushGuardFailure(
  diagnostics: Diagnostic[],
  tag: string,
  message: string,
  hint: string,
): void {
  diagnostics.push({ severity: "error", code: GUARD_ERROR_CODE, tag, message, hint });
}

function parseAttrs(region: string): ReadonlyMap<string, string> {
  const attrs = new Map<string, string>();
  for (const match of region.matchAll(ATTR_RE)) {
    const name = (match[1] ?? "").toLowerCase();
    if (name !== "" && !attrs.has(name)) attrs.set(name, match[2] ?? match[3] ?? match[4] ?? "");
  }
  return attrs;
}

function checkCss(css: string, source: string, diagnostics: Diagnostic[]): void {
  if (/@import\b/i.test(css)) {
    pushGuardFailure(
      diagnostics,
      TAG_EXTERNAL,
      `@import in ${source} fetches an external stylesheet`,
      "Inline every stylesheet into a single <style> element; the artifact must not fetch anything.",
    );
  }
  const withoutImports = css.replace(/@import[^;]*;?/gi, " ");
  for (const match of withoutImports.matchAll(CSS_URL_RE)) {
    const url = match[2] ?? "";
    if (isExternalUrl(url)) {
      pushGuardFailure(
        diagnostics,
        TAG_EXTERNAL,
        `url(${url}) in ${source} fetches an external resource`,
        "Reference only data: URIs or same-document fragments inside url().",
      );
    }
  }
}

function inspectTag(tag: ParsedTag, diagnostics: Diagnostic[]): void {
  const name = tag.name.toLowerCase();
  if (name === "astro-island") {
    pushGuardFailure(
      diagnostics,
      TAG_ISLAND,
      "<astro-island> framework island found",
      "Ship pure static HTML; framework runtimes and hydration islands are forbidden (S-03).",
    );
  }
  if (name === "iframe") {
    pushGuardFailure(
      diagnostics,
      TAG_MEDIA,
      "<iframe> found in the artifact",
      "Playground iframes live only in the dev-only /__playground shell, never in the report.",
    );
  }
  for (const [attr, value] of tag.attrs) {
    if (attr === "data-lr-playground") {
      pushGuardFailure(
        diagnostics,
        TAG_MEDIA,
        `data-lr-playground attribute found on <${name}>`,
        "Playground hooks are dev-shell-only; strip them from the built artifact.",
      );
    } else if (attr.startsWith("data-astro-") && !attr.startsWith("data-astro-cid-")) {
      pushGuardFailure(
        diagnostics,
        TAG_ISLAND,
        `Astro hydration attribute ${attr} found on <${name}>`,
        "Remove hydration markers (data-astro-exec/rerun); static data-astro-cid-* style scopes are allowed.",
      );
    } else if (attr === "src" && isExternalUrl(value)) {
      pushGuardFailure(
        diagnostics,
        TAG_EXTERNAL,
        `<${name} src="${value}"> fetches an external resource`,
        "Inline the resource as a data: URI; only data: URIs may be fetched.",
      );
    } else if (attr === "srcset") {
      for (const candidate of value.split(",")) {
        const url = candidate.trim().split(/\s+/)[0] ?? "";
        if (url !== "" && isExternalUrl(url)) {
          pushGuardFailure(
            diagnostics,
            TAG_EXTERNAL,
            `<${name} srcset> fetches an external image "${url}"`,
            "Inline every srcset candidate as a data: URI.",
          );
        }
      }
    } else if (attr === "style") {
      checkCss(value, `style attribute on <${name}>`, diagnostics);
    }
  }
  if (name === "link") {
    const rel = (tag.attrs.get("rel") ?? "").toLowerCase();
    const href = tag.attrs.get("href") ?? "";
    if (FORBIDDEN_LINK_RELS.some((blocked) => rel.split(/\s+/).includes(blocked))) {
      pushGuardFailure(
        diagnostics,
        TAG_EXTERNAL,
        `<link rel="${rel}"> loads an external resource`,
        "Inline styles into <style>; use data: URIs for icons or drop them.",
      );
    } else if (isExternalUrl(href)) {
      pushGuardFailure(
        diagnostics,
        TAG_EXTERNAL,
        `<link href="${href}"> references an external resource`,
        "Point <link> at data: URIs only, or remove it.",
      );
    }
  }
  if (name === "img") {
    const src = tag.attrs.get("src") ?? "";
    if (!src.trimStart().startsWith("data:image/")) {
      pushGuardFailure(
        diagnostics,
        TAG_MEDIA,
        `<img> src is not a data:image/ URI (got "${src}")`,
        'The S-02 media pipeline must inline every image as <img src="data:image/...">.',
      );
    }
  }
}

/**
 * Extracts <script>/<style> raw-text bodies before scanning real opening tags so escaped
 * `&lt;script src="..."&gt;` prose inside <pre><code> blocks never triggers false positives.
 */
export function inspectSingleFileHtml(html: string): readonly Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const withoutComments = html.replace(/<!--[\s\S]*?-->/g, " ");
  const scriptTags: ParsedTag[] = [];
  const styleBodies: string[] = [];
  for (const match of withoutComments.matchAll(SCRIPT_BODY_RE)) {
    scriptTags.push({ name: "script", attrs: parseAttrs(match[1] ?? "") });
  }
  for (const match of withoutComments.matchAll(STYLE_BODY_RE)) {
    styleBodies.push(match[2] ?? "");
  }
  const rest = withoutComments.replace(SCRIPT_BODY_RE, "").replace(STYLE_BODY_RE, "");

  for (const body of styleBodies) checkCss(body, "inline <style>", diagnostics);
  if (!styleBodies.some((body) => body.includes("--color-background"))) {
    pushGuardFailure(
      diagnostics,
      TAG_INLINE,
      "no inline <style> defines --color-background",
      "The compiled theme must define --color-background inside an inline <style> element.",
    );
  }

  const roleCounts = new Map<string, number>();
  for (const script of scriptTags) {
    if (script.attrs.has("src")) {
      pushGuardFailure(
        diagnostics,
        TAG_EXTERNAL,
        "<script src> loads an external script",
        "Fold behavior into the allowed inline theme-toggle/lang-toggle scripts.",
      );
    }
    if ((script.attrs.get("type") ?? "").trim().toLowerCase() === "module") {
      pushGuardFailure(
        diagnostics,
        TAG_ISLAND,
        '<script type="module"> module script found',
        "Emit classic inline scripts only; no module graph may ship.",
      );
    }
    const role = script.attrs.get("data-lr-script");
    if (role === undefined || !ALLOWED_SCRIPT_ROLES.includes(role)) {
      pushGuardFailure(
        diagnostics,
        TAG_INLINE,
        "<script> is unmarked or carries an unknown data-lr-script role",
        'Every <script> must declare data-lr-script="theme-toggle" or data-lr-script="lang-toggle".',
      );
    } else {
      roleCounts.set(role, (roleCounts.get(role) ?? 0) + 1);
    }
  }
  if (scriptTags.length > MAX_SCRIPTS) {
    pushGuardFailure(
      diagnostics,
      TAG_INLINE,
      `${scriptTags.length} <script> tags exceed the budget of ${MAX_SCRIPTS}`,
      "Ship at most two inline scripts: theme-toggle and lang-toggle.",
    );
  }
  for (const [role, count] of roleCounts) {
    if (count > 1) {
      pushGuardFailure(
        diagnostics,
        TAG_INLINE,
        `duplicate script role "${role}" (${count} occurrences)`,
        `Keep exactly one data-lr-script="${role}" script.`,
      );
    }
  }

  for (const match of rest.matchAll(TAG_RE)) {
    inspectTag({ name: match[1] ?? "", attrs: parseAttrs(match[2] ?? "") }, diagnostics);
  }
  return diagnostics;
}
