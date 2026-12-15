import postcss from "postcss";
import type { AtRule, Container, Root, Rule } from "postcss";
import selectorParser from "postcss-selector-parser";
import valueParser from "postcss-value-parser";
import { LionReportError } from "../errors.ts";
import type { StyleOptimizer } from "../plugins/types.ts";
import type { PrimitiveKind } from "../types.ts";

/** Same-document `#fragment` pattern shared between PostCSS scan and `parse5` Single-File Guard. */
export const SAME_DOCUMENT_FRAGMENT_RE = /^#[A-Za-z_][A-Za-z0-9_.:-]*$/;

export function isAllowedCssUrlValue(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    return false;
  }
  if (SAME_DOCUMENT_FRAGMENT_RE.test(trimmed)) {
    return true;
  }
  if (/^data:image\/[a-zA-Z0-9.+-]+(?:;[a-zA-Z0-9=+.-]+)*,/i.test(trimmed)) {
    return true;
  }
  if (/^data:font\/woff2;base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return true;
  }
  return false;
}

/**
 * Extracts and validates every `url(...)` function inside a CSS declaration value or SVG presentation
 * attribute value. Returns the list of offending URLs (empty array when clean).
 */
export function findDisallowedCssUrlsInValue(cssValue: string): readonly string[] {
  const disallowed: string[] = [];
  const parsed = valueParser(cssValue);
  parsed.walk((node) => {
    if (node.type === "function" && node.value.toLowerCase() === "url") {
      const inner = node.nodes
        .map((child) => child.value)
        .join("")
        .trim();
      if (!isAllowedCssUrlValue(inner)) {
        disallowed.push(inner.length > 0 ? inner : "<empty>");
      }
    }
  });
  return disallowed;
}

/**
 * Derives deterministic Light DOM custom element host tag from a scoped component ID:
 * - `@lion-report/<slug>` -> `lr-<slug>` (e.g. `@lion-report/kpi-grid` -> `lr-kpi-grid`)
 * - `@<scope>/<slug>` -> `lr-<scope>-<slug>` (e.g. `@acme/callout` -> `lr-acme-callout`)
 */
export function deriveComponentHostTag(scopedId: string): string {
  const match = /^@([a-z0-9-]+)\/([a-z][a-z0-9-]*)$/.exec(scopedId.trim());
  if (match === null) {
    throw new LionReportError({
      code: "asset-manifest-invalid",
      exitCode: 1,
      message: `Cannot derive custom element host tag from invalid component id "${scopedId}".`,
    });
  }
  const scope = match[1] ?? "";
  const slug = match[2] ?? "";
  return scope === "lion-report" ? `lr-${slug}` : `lr-${scope}-${slug}`;
}

function throwUnsafeCss(message: string, file?: string): never {
  throw new LionReportError({
    code: "unsafe-asset-css",
    exitCode: 1,
    message: file !== undefined ? `${message} (in ${file})` : message,
    hint: "Remove @import, external url(...), and global html/body/:root selectors from asset stylesheets.",
    diagnostics: [
      {
        severity: "error",
        code: "unsafe-asset-css",
        message,
        file,
      },
    ],
  });
}

function parseCssRoot(css: string, file?: string): Root {
  try {
    return postcss.parse(css, { from: file });
  } catch (err) {
    throwUnsafeCss(`Invalid CSS syntax: ${err instanceof Error ? err.message : String(err)}`, file);
  }
}

/**
 * Scans any stylesheet (`theme.css`, `template/style.css`, `print.css`, `component/style.css`, or KaTeX CSS)
 * for `@import` rules and disallowed `url(...)` references (`D-05` Verdict 2 / Ticket 10 Seam 4).
 */
export function verifyStylesheetSecurity(css: string, file?: string): Root {
  const root = parseCssRoot(css, file);

  root.walkAtRules((atRule) => {
    if (atRule.name.toLowerCase() === "import") {
      throwUnsafeCss(`CSS @import is forbidden ("@import ${atRule.params}")`, file);
    }
  });

  root.walkDecls((decl) => {
    const badUrls = findDisallowedCssUrlsInValue(decl.value);
    if (badUrls.length > 0) {
      throwUnsafeCss(
        `Disallowed CSS url(...) target(s) in "${decl.prop}": ${badUrls.join(", ")}`,
        file,
      );
    }
  });

  return root;
}

const BANNED_COMPONENT_GLOBAL_TAGS = new Set(["html", "body"]);

function scopeSingleSelector(rawSelector: string, hostTag: string, file?: string): string {
  const processor = selectorParser((selectors) => {
    selectors.each((sel) => {
      sel.walk((node) => {
        if (node.type === "tag" && BANNED_COMPONENT_GLOBAL_TAGS.has(node.value.toLowerCase())) {
          throwUnsafeCss(
            `Global "${node.value}" selector is forbidden inside component style.css`,
            file,
          );
        }
        if (node.type === "pseudo" && node.value.toLowerCase() === ":root") {
          throwUnsafeCss('Global ":root" selector is forbidden inside component style.css', file);
        }
      });

      let touchedHost = false;

      sel.walkPseudos((pseudo) => {
        const lower = pseudo.value.toLowerCase();
        if (lower === ":host") {
          touchedHost = true;
          if (pseudo.nodes && pseudo.nodes.length > 0) {
            // `:host(.compact)` -> `lr-compare.compact`
            const innerStr = pseudo.nodes.map((n) => n.toString().trim()).join("");
            const replacement = selectorParser().astSync(`${hostTag}${innerStr}`);
            const firstSel = replacement.first;
            if (firstSel !== undefined) {
              pseudo.replaceWith(...firstSel.nodes);
            }
          } else {
            pseudo.replaceWith(selectorParser.tag({ value: hostTag }));
          }
        }
      });

      if (touchedHost) {
        return;
      }

      // Check if selector already begins with `hostTag`
      const firstMeaningful = sel.nodes.find((n) => n.type !== "comment");
      if (
        firstMeaningful !== undefined &&
        firstMeaningful.type === "tag" &&
        firstMeaningful.value.toLowerCase() === hostTag
      ) {
        return;
      }

      if (firstMeaningful !== undefined) {
        firstMeaningful.spaces.before = "";
      }
      sel.prepend(selectorParser.combinator({ value: " " }));
      sel.prepend(selectorParser.tag({ value: hostTag }));
    });
  });

  return processor.processSync(rawSelector);
}

function isInsideSkippedAtRule(node: Container): boolean {
  let curr: Container | Root | undefined = node.parent as Container | Root | undefined;
  while (curr !== undefined && curr.type !== "root") {
    if (curr.type === "atrule") {
      const name = (curr as AtRule).name.toLowerCase();
      if (name === "keyframes" || name === "-webkit-keyframes" || name === "font-face") {
        return true;
      }
    }
    curr = curr.parent as Container | Root | undefined;
  }
  return false;
}

/**
 * Validates and auto-scopes a component's `style.css` to its Light DOM `<lr-*>` host element:
 * - Prepends `<hostTag> { display: block; }` (or `display: inline;` for inline components) so browser
 *   custom-element defaults never break block margins or `@container` queries.
 * - Rejects `html`, `body`, and `:root` selectors (`unsafe-asset-css`, `exitCode: 1`).
 * - Rewrites `:host` / `:host(<sel>)` and prefixes rules inside top-level, `@media`, `@supports`,
 *   and `@container` blocks while skipping `@keyframes` and `@font-face`.
 */
export function scopeComponentStylesheet(options: {
  readonly css: string;
  readonly hostTag: string;
  readonly componentKind: PrimitiveKind;
  readonly file?: string | undefined;
}): string {
  const hostTag = options.hostTag.toLowerCase();
  const defaultDisplay = options.componentKind === "inline" ? "inline" : "block";
  const hostBaseRule = `${hostTag} { display: ${defaultDisplay}; }`;

  if (options.css.trim().length === 0) {
    return hostBaseRule;
  }

  const root = verifyStylesheetSecurity(options.css, options.file);

  root.walkRules((rule: Rule) => {
    if (isInsideSkippedAtRule(rule)) {
      return;
    }
    rule.selector = scopeSingleSelector(rule.selector, hostTag, options.file);
  });

  return `${hostBaseRule}\n${root.toString().trim()}`;
}

/** Deterministically merges ordered CSS layers and applies any registered `StyleOptimizer` plugins. */
export async function mergeAndOptimizeStylesheets(
  layers: readonly string[],
  optimizers: readonly StyleOptimizer[] = [],
): Promise<string> {
  let merged = layers
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk.length > 0)
    .join("\n\n");

  const sortedOptimizers = [...optimizers].sort((a, b) => a.priority - b.priority);
  for (const optimizer of sortedOptimizers) {
    merged = await optimizer.optimize(merged);
  }
  return merged;
}
