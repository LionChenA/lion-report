import { parse } from "parse5";
import type { DefaultTreeAdapterTypes } from "parse5";
import postcss from "postcss";
import {
  CANONICAL_L1_BEHAVIOR_ORDER,
  computeCspScriptSha256,
  isKnownL1Behavior,
} from "../render/behaviors.ts";
import { SAME_DOCUMENT_FRAGMENT_RE, findDisallowedCssUrlsInValue } from "../render/css-scope.ts";
import type { Diagnostic } from "../types.ts";

export const GUARD_ERROR_CODE = "single-file-guard-failed";

const SVG_NS = "http://www.w3.org/2000/svg";
const MAX_L1_SCRIPTS = CANONICAL_L1_BEHAVIOR_ORDER.length;

const TAG_CSP = "csp";
const TAG_EXTERNAL = "external-fetch";
const TAG_ISLAND = "framework-island";
const TAG_INLINE = "inline-budget";
const TAG_MEDIA = "media-shell";
const TAG_SVG = "svg-security";

const FORBIDDEN_LINK_RELS: ReadonlySet<string> = new Set([
  "stylesheet",
  "preload",
  "modulepreload",
  "icon",
  "shortcut",
  "prefetch",
  "dns-prefetch",
  "preconnect",
]);

const FORBIDDEN_EMBED_ELEMENTS: ReadonlySet<string> = new Set([
  "iframe",
  "frame",
  "frameset",
  "object",
  "embed",
  "applet",
  "base",
  "lr-dev-workbench",
]);

const FORBIDDEN_NAVIGATION_SCHEMES: ReadonlySet<string> = new Set([
  "javascript:",
  "vbscript:",
  "data:",
  "blob:",
]);

const SVG_URL_PRESENTATION_ATTRS: ReadonlySet<string> = new Set([
  "clip-path",
  "mask",
  "filter",
  "fill",
  "stroke",
  "marker",
  "marker-start",
  "marker-mid",
  "marker-end",
]);

const SVG_FRAGMENT_ONLY_ELEMENTS: ReadonlySet<string> = new Set([
  "use",
  "mpath",
  "textpath",
  "pattern",
  "lineargradient",
  "radialgradient",
  "filter",
  "mask",
  "clippath",
  "animate",
  "animatetransform",
  "animatemotion",
  "set",
]);

export function pushGuardFailure(
  diagnostics: Diagnostic[],
  tag: string,
  message: string,
  hint: string,
): void {
  diagnostics.push({ severity: "error", code: GUARD_ERROR_CODE, tag, message, hint });
}

function getAttr(el: DefaultTreeAdapterTypes.Element, lowerName: string): string | undefined {
  for (const attr of el.attrs) {
    if (attr.name.toLowerCase() === lowerName) {
      return attr.value;
    }
  }
  return undefined;
}

function getElementText(el: DefaultTreeAdapterTypes.Element): string {
  let out = "";
  for (const child of el.childNodes) {
    if ("value" in child && typeof child.value === "string" && child.nodeName === "#text") {
      out += child.value;
    }
  }
  return out;
}

function isAllowedDataImageUri(raw: string): boolean {
  return /^data:image\/[a-zA-Z0-9.+-]+(?:;[a-zA-Z0-9=+.-]+)*,/i.test(raw.trim());
}

function checkNavigationHref(
  rawHref: string,
  elementLabel: string,
  diagnostics: Diagnostic[],
): void {
  const trimmed = rawHref.trim();
  if (trimmed.length === 0) return;
  if (trimmed.startsWith("//")) {
    pushGuardFailure(
      diagnostics,
      TAG_MEDIA,
      `Protocol-relative navigation href "${trimmed}" on ${elementLabel} is ambiguous offline`,
      "Use an explicit scheme such as https://, mailto:, file:, vscode:, or a local #anchor.",
    );
    return;
  }
  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*:)/.exec(trimmed);
  if (schemeMatch !== null) {
    const scheme = (schemeMatch[1] ?? "").toLowerCase();
    if (FORBIDDEN_NAVIGATION_SCHEMES.has(scheme)) {
      pushGuardFailure(
        diagnostics,
        TAG_MEDIA,
        `Forbidden URI scheme "${scheme}" in href on ${elementLabel}`,
        "Remove javascript:, vbscript:, data:, and blob: URIs from navigation links.",
      );
    }
  }
}

function inspectStylesheetBlock(css: string, sourceLabel: string, diagnostics: Diagnostic[]): void {
  let root;
  try {
    root = postcss.parse(css);
  } catch (err) {
    pushGuardFailure(
      diagnostics,
      TAG_INLINE,
      `Malformed CSS in ${sourceLabel}: ${err instanceof Error ? err.message : String(err)}`,
      "Ensure every inline <style> block contains valid CSS.",
    );
    return;
  }

  root.walkAtRules((atRule) => {
    if (atRule.name.toLowerCase() === "import") {
      pushGuardFailure(
        diagnostics,
        TAG_EXTERNAL,
        `@import in ${sourceLabel} fetches an external stylesheet`,
        "Inline every stylesheet into <style>; external @import is forbidden.",
      );
    }
  });

  root.walkDecls((decl) => {
    const badUrls = findDisallowedCssUrlsInValue(decl.value);
    for (const url of badUrls) {
      pushGuardFailure(
        diagnostics,
        TAG_EXTERNAL,
        `url(${url}) in ${sourceLabel} (${decl.prop}) fetches a disallowed resource`,
        "Reference only data:image/*, data:font/woff2;base64,*, or #fragment inside CSS url().",
      );
    }
  });
}

function inspectInlineStyleAttr(
  styleValue: string,
  tagLabel: string,
  diagnostics: Diagnostic[],
): void {
  if (/@import\b/i.test(styleValue)) {
    pushGuardFailure(
      diagnostics,
      TAG_EXTERNAL,
      `@import inside style attribute on <${tagLabel}> is forbidden`,
      "Remove @import from inline style attributes.",
    );
  }
  const badUrls = findDisallowedCssUrlsInValue(styleValue);
  for (const url of badUrls) {
    pushGuardFailure(
      diagnostics,
      TAG_EXTERNAL,
      `url(${url}) in style attribute on <${tagLabel}> fetches a disallowed resource`,
      "Reference only data:image/*, data:font/woff2;base64,*, or #fragment inside url().",
    );
  }
}

function parseCspDirectives(content: string): ReadonlyMap<string, readonly string[]> {
  const map = new Map<string, readonly string[]>();
  for (const part of content.split(";")) {
    const tokens = part
      .trim()
      .split(/\s+/)
      .filter((t) => t.length > 0);
    const name = tokens[0]?.toLowerCase();
    if (name !== undefined && !map.has(name)) {
      map.set(name, tokens.slice(1));
    }
  }
  return map;
}

function verifyMandatoryCsp(
  cspElementsInHead: readonly DefaultTreeAdapterTypes.Element[],
  expectedScriptHashes: readonly string[],
  diagnostics: Diagnostic[],
): void {
  if (cspElementsInHead.length === 0) {
    pushGuardFailure(
      diagnostics,
      TAG_CSP,
      'Missing mandatory <meta http-equiv="Content-Security-Policy"> inside <head>',
      "Emit buildMandatoryCspPolicy() at the top of <head> locking default-src and connect-src to 'none'.",
    );
    return;
  }
  if (cspElementsInHead.length > 1) {
    pushGuardFailure(
      diagnostics,
      TAG_CSP,
      `Found ${String(cspElementsInHead.length)} Content-Security-Policy <meta> tags; expected exactly 1`,
      "Emit a single canonical Content-Security-Policy <meta> tag in <head>.",
    );
  }

  const content = getAttr(cspElementsInHead[0] as DefaultTreeAdapterTypes.Element, "content") ?? "";
  const directives = parseCspDirectives(content);

  const requiredExact: readonly (readonly [string, string])[] = [
    ["default-src", "'none'"],
    ["connect-src", "'none'"],
    ["img-src", "data:"],
    ["font-src", "data:"],
    ["base-uri", "'none'"],
    ["form-action", "'none'"],
    ["object-src", "'none'"],
  ];

  for (const [dirName, expectedVal] of requiredExact) {
    const actual = directives.get(dirName);
    if (actual === undefined || actual.join(" ") !== expectedVal) {
      pushGuardFailure(
        diagnostics,
        TAG_CSP,
        `CSP directive "${dirName}" must equal "${expectedVal}" (got "${actual?.join(" ") ?? "<missing>"}")`,
        `Lock "${dirName} ${expectedVal}" in the production <meta> Content-Security-Policy.`,
      );
    }
  }

  const scriptSrc = directives.get("script-src");
  if (scriptSrc === undefined) {
    pushGuardFailure(
      diagnostics,
      TAG_CSP,
      'CSP is missing mandatory "script-src" directive',
      "Specify script-src 'none' (when 0 scripts) or exact 'sha256-...' hashes for active L1 behavior scripts.",
    );
    return;
  }

  if (scriptSrc.includes("'unsafe-inline'") || scriptSrc.includes("'unsafe-eval'")) {
    pushGuardFailure(
      diagnostics,
      TAG_CSP,
      `CSP script-src forbids 'unsafe-inline' and 'unsafe-eval' (got "${scriptSrc.join(" ")}")`,
      "Authorize inline L1 scripts strictly via exact 'sha256-...' hashes.",
    );
  }

  const expectedScriptSrc =
    expectedScriptHashes.length === 0 ? ["'none'"] : [...expectedScriptHashes];
  if (
    scriptSrc.length !== expectedScriptSrc.length ||
    scriptSrc.some((tok, idx) => tok !== expectedScriptSrc[idx])
  ) {
    pushGuardFailure(
      diagnostics,
      TAG_CSP,
      `CSP script-src "${scriptSrc.join(" ")}" does not match inline <script> SHA-256 hashes "${expectedScriptSrc.join(" ")}"`,
      "Recompute CSP script-src hashes from the exact inline <script data-lr-behavior-script> bodies.",
    );
  }
}

function inspectSvgElement(el: DefaultTreeAdapterTypes.Element, diagnostics: Diagnostic[]): void {
  const lowerTag = el.tagName.toLowerCase();

  if (lowerTag === "script" || lowerTag === "foreignobject") {
    pushGuardFailure(
      diagnostics,
      TAG_SVG,
      `Forbidden <${el.tagName}> element inside inline <svg>`,
      "Remove <script> and <foreignObject> from inline <svg> trees.",
    );
  }

  for (const attr of el.attrs) {
    const attrName = attr.name.toLowerCase();
    const val = attr.value.trim();

    if (attrName.startsWith("on")) {
      pushGuardFailure(
        diagnostics,
        TAG_SVG,
        `Event handler attribute "${attr.name}" found on SVG <${el.tagName}>`,
        "Inline event handler attributes are forbidden anywhere in the document.",
      );
    } else if (attrName === "style") {
      inspectInlineStyleAttr(attr.value, `svg:${el.tagName}`, diagnostics);
    } else if (SVG_URL_PRESENTATION_ATTRS.has(attrName)) {
      const badUrls = findDisallowedCssUrlsInValue(val);
      for (const url of badUrls) {
        pushGuardFailure(
          diagnostics,
          TAG_EXTERNAL,
          `Disallowed url(${url}) in SVG presentation attribute ${attr.name} on <${el.tagName}>`,
          "SVG presentation url() attributes may only reference same-document #id fragments or data:image/*.",
        );
      }
    } else if (attrName === "href" || attrName === "xlink:href") {
      if (lowerTag === "a") {
        checkNavigationHref(val, "svg <a>", diagnostics);
      } else if (lowerTag === "image" || lowerTag === "feimage") {
        if (!isAllowedDataImageUri(val) && !SAME_DOCUMENT_FRAGMENT_RE.test(val)) {
          pushGuardFailure(
            diagnostics,
            TAG_SVG,
            `SVG <${el.tagName} ${attr.name}="${val}"> must reference a data:image/* URI or #id fragment`,
            "Inline external SVG images as data:image/* URIs.",
          );
        }
      } else if (SVG_FRAGMENT_ONLY_ELEMENTS.has(lowerTag)) {
        if (!SAME_DOCUMENT_FRAGMENT_RE.test(val)) {
          pushGuardFailure(
            diagnostics,
            TAG_SVG,
            `SVG <${el.tagName} ${attr.name}="${val}"> must reference a same-document #id fragment`,
            "External SVG <use> / resource references are forbidden offline.",
          );
        }
      } else if (!SAME_DOCUMENT_FRAGMENT_RE.test(val) && !isAllowedDataImageUri(val)) {
        pushGuardFailure(
          diagnostics,
          TAG_SVG,
          `SVG <${el.tagName} ${attr.name}="${val}"> references an external or unsafe URI`,
          "Restrict SVG href/xlink:href attributes to #id fragments or data:image/*.",
        );
      }
    }
  }
}

/**
 * Full HTML5 & inline `<svg>` AST inspection via `parse5` + `postcss` (`D-05` Verdict 2):
 * escaped `&lt;script src="..."&gt;` inside `<pre><code>` is parsed as `#text`, never as elements.
 */
export function inspectSingleFileHtml(html: string): readonly Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const document = parse(html);

  const cspMetasInHead: DefaultTreeAdapterTypes.Element[] = [];
  const styleBodies: string[] = [];
  const validScriptHashes: string[] = [];
  const behaviorCounts = new Map<string, number>();
  let totalScriptCount = 0;

  function walk(node: DefaultTreeAdapterTypes.Node, inHead: boolean, inSvg: boolean): void {
    if ("tagName" in node && "attrs" in node) {
      const el = node;
      const lowerName = el.tagName.toLowerCase();
      const isSvgNode = inSvg || el.namespaceURI === SVG_NS || lowerName === "svg";
      const nextInHead = inHead || lowerName === "head";

      if (lowerName === "style") {
        const cssText = getElementText(el);
        styleBodies.push(cssText);
        inspectStylesheetBlock(
          cssText,
          isSvgNode ? "inline <svg> <style>" : "inline <style>",
          diagnostics,
        );
      }

      if (isSvgNode) {
        inspectSvgElement(el, diagnostics);
      } else {
        inspectHtmlElement(el, nextInHead);
      }

      for (const child of el.childNodes) {
        walk(child, lowerName === "head" ? true : inHead && lowerName !== "body", isSvgNode);
      }
      return;
    }

    if ("childNodes" in node && Array.isArray(node.childNodes)) {
      for (const child of node.childNodes) {
        walk(child, inHead, inSvg);
      }
    }
  }

  function inspectHtmlElement(el: DefaultTreeAdapterTypes.Element, insideHead: boolean): void {
    const name = el.tagName.toLowerCase();

    if (name === "astro-island") {
      pushGuardFailure(
        diagnostics,
        TAG_ISLAND,
        "<astro-island> framework island found",
        "Ship pure static HTML; framework runtimes and hydration islands are forbidden.",
      );
    }

    if (FORBIDDEN_EMBED_ELEMENTS.has(name)) {
      pushGuardFailure(
        diagnostics,
        TAG_MEDIA,
        `<${name}> element is forbidden in a production single-file report`,
        name === "lr-dev-workbench"
          ? "<lr-dev-workbench> is dev-only and must never appear in build output."
          : `Remove <${name}>; embedded browsing contexts and plugins violate offline single-file isolation.`,
      );
    }

    if (name === "meta") {
      const httpEquiv = (getAttr(el, "http-equiv") ?? "").trim().toLowerCase();
      if (httpEquiv === "content-security-policy") {
        if (insideHead) {
          cspMetasInHead.push(el);
        } else {
          pushGuardFailure(
            diagnostics,
            TAG_CSP,
            '<meta http-equiv="Content-Security-Policy"> must reside inside <head>',
            "Move the Content-Security-Policy <meta> tag into <head>.",
          );
        }
      } else if (httpEquiv === "refresh") {
        pushGuardFailure(
          diagnostics,
          TAG_EXTERNAL,
          '<meta http-equiv="refresh"> redirect is forbidden',
          "Remove meta refresh redirects from offline reports.",
        );
      }
    }

    if (name === "script") {
      totalScriptCount += 1;
      if (getAttr(el, "src") !== undefined) {
        pushGuardFailure(
          diagnostics,
          TAG_EXTERNAL,
          "<script src> loads an external script",
          "Only inline L1 behavior IIFE scripts authorized by SHA-256 CSP hashes are permitted.",
        );
      }
      if ((getAttr(el, "type") ?? "").trim().toLowerCase() === "module") {
        pushGuardFailure(
          diagnostics,
          TAG_ISLAND,
          '<script type="module"> module script found',
          "Emit classic inline IIFE behavior scripts only; no ES module graph may ship.",
        );
      }
      const behaviorRole = getAttr(el, "data-lr-behavior-script");
      if (behaviorRole === undefined || !isKnownL1Behavior(behaviorRole)) {
        pushGuardFailure(
          diagnostics,
          TAG_INLINE,
          `<script> is unmarked or carries an unknown data-lr-behavior-script="${behaviorRole ?? ""}"`,
          `Every <script> must declare data-lr-behavior-script="<name>" from (${CANONICAL_L1_BEHAVIOR_ORDER.join(", ")}).`,
        );
      } else {
        behaviorCounts.set(behaviorRole, (behaviorCounts.get(behaviorRole) ?? 0) + 1);
        validScriptHashes.push(computeCspScriptSha256(getElementText(el)));
      }
    }

    for (const attr of el.attrs) {
      const attrName = attr.name.toLowerCase();
      const value = attr.value;

      if (attrName.startsWith("on")) {
        pushGuardFailure(
          diagnostics,
          TAG_INLINE,
          `Inline event handler attribute "${attr.name}" found on <${name}>`,
          "Use declarative data-lr-behavior attributes and CSP-hashed L1 behavior scripts instead of on* attributes.",
        );
      } else if (attrName === "data-lr-playground") {
        pushGuardFailure(
          diagnostics,
          TAG_MEDIA,
          `data-lr-playground attribute found on <${name}>`,
          "Dev workbench hooks must never leak into the built report.",
        );
      } else if (attrName.startsWith("data-astro-") && !attrName.startsWith("data-astro-cid-")) {
        pushGuardFailure(
          diagnostics,
          TAG_ISLAND,
          `Framework hydration attribute ${attrName} found on <${name}>`,
          "Remove framework hydration attributes from static HTML output.",
        );
      } else if (attrName === "style") {
        inspectInlineStyleAttr(value, name, diagnostics);
      } else if (attrName === "src" && name !== "img" && name !== "script") {
        if (!value.trim().toLowerCase().startsWith("data:")) {
          pushGuardFailure(
            diagnostics,
            TAG_EXTERNAL,
            `<${name} src="${value}"> fetches an external resource`,
            "Inline embedded media as data: URIs; external src URLs are forbidden.",
          );
        }
      } else if (attrName === "poster") {
        if (!isAllowedDataImageUri(value)) {
          pushGuardFailure(
            diagnostics,
            TAG_EXTERNAL,
            `<${name} poster="${value}"> fetches an external image`,
            "Inline poster images as data:image/* URIs.",
          );
        }
      } else if (attrName === "srcset") {
        for (const candidate of value.split(",")) {
          const url = candidate.trim().split(/\s+/)[0] ?? "";
          if (url !== "" && !isAllowedDataImageUri(url)) {
            pushGuardFailure(
              diagnostics,
              TAG_EXTERNAL,
              `<${name} srcset> candidate "${url}" is not a data:image/* URI`,
              "Inline every srcset candidate as a data:image/* URI.",
            );
          }
        }
      }
    }

    if (name === "a") {
      const href = getAttr(el, "href");
      if (href !== undefined) {
        checkNavigationHref(href, "<a>", diagnostics);
      }
    }

    if (name === "link") {
      const relTokens = (getAttr(el, "rel") ?? "")
        .toLowerCase()
        .split(/\s+/)
        .filter((t) => t.length > 0);
      const href = (getAttr(el, "href") ?? "").trim();
      if (relTokens.some((tok) => FORBIDDEN_LINK_RELS.has(tok))) {
        pushGuardFailure(
          diagnostics,
          TAG_EXTERNAL,
          `<link rel="${relTokens.join(" ")}"> loads an external resource`,
          "Inline all stylesheets and fonts inside <style>; remove external <link> tags.",
        );
      } else if (href.length > 0 && !href.toLowerCase().startsWith("data:")) {
        pushGuardFailure(
          diagnostics,
          TAG_EXTERNAL,
          `<link href="${href}"> references an external resource`,
          "Point <link> at data: URIs only, or remove it.",
        );
      }
    }

    if (name === "img") {
      const src = getAttr(el, "src") ?? "";
      if (!isAllowedDataImageUri(src)) {
        pushGuardFailure(
          diagnostics,
          TAG_MEDIA,
          `<img> src is not a data:image/* URI (got "${src}")`,
          'Inline every image through the media pipeline as <img src="data:image/...">.',
        );
      }
    }
  }

  walk(document, false, false);

  if (!styleBodies.some((body) => body.includes("--color-background"))) {
    pushGuardFailure(
      diagnostics,
      TAG_INLINE,
      "no inline <style> defines --color-background",
      "The compiled theme must define --color-background inside an inline <style> element.",
    );
  }

  if (totalScriptCount > MAX_L1_SCRIPTS) {
    pushGuardFailure(
      diagnostics,
      TAG_INLINE,
      `${String(totalScriptCount)} <script> tags exceed the L1 behavior budget of ${String(MAX_L1_SCRIPTS)}`,
      `Ship at most ${String(MAX_L1_SCRIPTS)} deduplicated L1 behavior scripts.`,
    );
  }

  for (const [role, count] of behaviorCounts) {
    if (count > 1) {
      pushGuardFailure(
        diagnostics,
        TAG_INLINE,
        `duplicate script behavior "${role}" (${String(count)} occurrences)`,
        `Emit at most one <script data-lr-behavior-script="${role}"> tag.`,
      );
    }
  }

  verifyMandatoryCsp(cspMetasInHead, validScriptHashes, diagnostics);

  return diagnostics;
}
