import { Features, transform, transformStyleAttribute } from "lightningcss";
import type {
  CustomAtRules,
  Function as CssFunction,
  Selector,
  SelectorComponent,
  TokenOrValue,
  Visitor,
} from "lightningcss";
import { LionReportError } from "../errors.ts";
import type { StyleOptimizer } from "../plugins/types.ts";
import type { PrimitiveKind } from "../types.ts";

/** Same-document `#fragment` pattern shared between Lightning CSS scan and `parse5` Single-File Guard. */
export const SAME_DOCUMENT_FRAGMENT_RE = /^#[A-Za-z_][A-Za-z0-9_.:-]*$/;

const BANNED_COMPONENT_GLOBAL_TAGS = new Set(["html", "body"]);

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

function extractUrlArgumentFromTokenList(args: readonly TokenOrValue[]): string {
  const parts: string[] = [];
  for (const item of args) {
    if (item.type === "token") {
      const tok = item.value;
      if (tok.type === "white-space" || tok.type === "comment") {
        continue;
      }
      if (
        tok.type === "string" ||
        tok.type === "ident" ||
        tok.type === "unquoted-url" ||
        tok.type === "bad-url" ||
        tok.type === "delim"
      ) {
        parts.push(tok.value);
      } else if (tok.type === "hash" || tok.type === "id-hash") {
        parts.push(`#${tok.value}`);
      }
    } else if (item.type === "url") {
      parts.push(item.value.url);
    }
  }
  return parts.join("").trim();
}

function createUrlCollectorVisitor(disallowed: string[]): Visitor<CustomAtRules> {
  const recordUrl = (rawUrl: string): void => {
    const trimmed = rawUrl.trim();
    if (!isAllowedCssUrlValue(trimmed)) {
      disallowed.push(trimmed.length > 0 ? trimmed : "<empty>");
    }
  };

  return {
    Url(url) {
      recordUrl(url.url);
    },
    Function: {
      url(fn: CssFunction) {
        recordUrl(extractUrlArgumentFromTokenList(fn.arguments));
      },
    },
    Token(token) {
      if (token.type === "bad-url") {
        disallowed.push(token.value.trim() || "<bad-url>");
      }
    },
  };
}

/**
 * Extracts and validates every `url(...)` function inside a CSS declaration value, inline `style="..."`
 * attribute, or SVG presentation attribute value using Rust `lightningcss`.
 */
export function findDisallowedCssUrlsInValue(cssValue: string): readonly string[] {
  const trimmed = cssValue.trim();
  if (trimmed.length === 0) {
    return [];
  }
  const disallowed: string[] = [];
  try {
    transformStyleAttribute({
      filename: "inline-value.css",
      code: Buffer.from(`--lr-probe: ${trimmed}`),
      errorRecovery: false,
      visitor: createUrlCollectorVisitor(disallowed),
    });
  } catch {
    // Fallback check when an inline `style="..."` contains multiple `;`-separated declarations
    try {
      transformStyleAttribute({
        filename: "inline-style.css",
        code: Buffer.from(trimmed),
        errorRecovery: false,
        visitor: createUrlCollectorVisitor(disallowed),
      });
    } catch {
      if (/url\s*\(/i.test(trimmed)) {
        disallowed.push("<malformed-url>");
      }
    }
  }
  return disallowed;
}

export interface StylesheetSecurityReport {
  readonly syntaxError?: string | undefined;
  readonly importUrls: readonly string[];
  readonly disallowedUrls: readonly string[];
}

/**
 * Non-throwing stylesheet AST security scan shared by `verifyStylesheetSecurity` and `guardSingleFile`.
 */
export function inspectStylesheetSecurity(css: string, file?: string): StylesheetSecurityReport {
  const importUrls: string[] = [];
  const disallowedUrls: string[] = [];
  const urlVisitor = createUrlCollectorVisitor(disallowedUrls);

  try {
    transform({
      filename: file ?? "stylesheet.css",
      code: Buffer.from(css),
      errorRecovery: false,
      visitor: {
        ...urlVisitor,
        Rule: {
          import(rule) {
            importUrls.push(rule.value.url);
          },
        },
      },
    });
  } catch (err) {
    return {
      syntaxError: err instanceof Error ? err.message : String(err),
      importUrls,
      disallowedUrls,
    };
  }

  return { importUrls, disallowedUrls };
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

/**
 * Scans any stylesheet (`theme.css`, `template/style.css`, `print.css`, `component/style.css`, or KaTeX CSS)
 * for syntax validity, `@import` rules, and disallowed `url(...)` references (`D-05` Verdict 2).
 */
export function verifyStylesheetSecurity(css: string, file?: string): void {
  const report = inspectStylesheetSecurity(css, file);
  if (report.syntaxError !== undefined) {
    throwUnsafeCss(`Invalid CSS syntax: ${report.syntaxError}`, file);
  }
  if (report.importUrls.length > 0) {
    throwUnsafeCss(`CSS @import is forbidden ("@import ${report.importUrls[0] ?? ""}")`, file);
  }
  if (report.disallowedUrls.length > 0) {
    throwUnsafeCss(`Disallowed CSS url(...) target(s): ${report.disallowedUrls.join(", ")}`, file);
  }
}

/**
 * Recursively inspects and rewrites a `lightningcss` `SelectorComponent[]` array, descending into
 * `:is()`, `:where()`, `:not()`, `:has()`, `:-webkit-any()`, `:host()`, `:nth-child(... of S)`,
 * `:local()`, `:global()`, and `::slotted()` so global `html`/`body`/`:root` bans can never be
 * bypassed inside functional pseudo-classes.
 */
function inspectAndRewriteSelector(
  sel: Selector,
  hostTag: string,
  isTopLevel: boolean,
  file?: string,
): Selector {
  const rewritten: SelectorComponent[] = [];

  for (const comp of sel) {
    if (comp.type === "type") {
      if (BANNED_COMPONENT_GLOBAL_TAGS.has(comp.name.toLowerCase())) {
        throwUnsafeCss(
          `Global "${comp.name}" selector is forbidden inside component style.css`,
          file,
        );
      }
      rewritten.push(comp);
      continue;
    }

    if (comp.type === "pseudo-class") {
      if (comp.kind === "root") {
        throwUnsafeCss('Global ":root" selector is forbidden inside component style.css', file);
      }

      if (comp.kind === "host") {
        const inner =
          comp.selectors !== undefined && comp.selectors !== null
            ? inspectAndRewriteSelector(comp.selectors, hostTag, false, file)
            : [];
        rewritten.push({ type: "type", name: hostTag }, ...inner);
        continue;
      }

      if (
        comp.kind === "not" ||
        comp.kind === "where" ||
        comp.kind === "is" ||
        comp.kind === "has"
      ) {
        rewritten.push({
          ...comp,
          selectors: comp.selectors.map((sub) =>
            inspectAndRewriteSelector(sub, hostTag, false, file),
          ),
        });
        continue;
      }

      if (comp.kind === "any") {
        rewritten.push({
          ...comp,
          selectors: comp.selectors.map((sub) =>
            inspectAndRewriteSelector(sub, hostTag, false, file),
          ),
        });
        continue;
      }

      if (comp.kind === "nth-child" || comp.kind === "nth-last-child") {
        if (comp.of !== undefined && comp.of !== null) {
          rewritten.push({
            ...comp,
            of: comp.of.map((sub) => inspectAndRewriteSelector(sub, hostTag, false, file)),
          });
          continue;
        }
      }

      if (comp.kind === "local" || comp.kind === "global") {
        rewritten.push({
          ...comp,
          selector: inspectAndRewriteSelector(comp.selector, hostTag, false, file),
        });
        continue;
      }
    }

    if (comp.type === "pseudo-element") {
      if (
        comp.kind === "slotted" ||
        comp.kind === "cue-function" ||
        comp.kind === "cue-region-function"
      ) {
        rewritten.push({
          ...comp,
          selector: inspectAndRewriteSelector(comp.selector, hostTag, false, file),
        });
        continue;
      }
    }

    rewritten.push(comp);
  }

  if (!isTopLevel) {
    return rewritten;
  }

  const first = rewritten[0];
  if (first !== undefined && first.type === "type" && first.name.toLowerCase() === hostTag) {
    return rewritten;
  }

  return [
    { type: "type", name: hostTag },
    { type: "combinator", value: "descendant" },
    ...rewritten,
  ];
}

/**
 * Validates and auto-scopes a component's `style.css` to its Light DOM `<lr-*>` host element
 * using `lightningcss`:
 * - Prepends `<hostTag> { display: block; }` (or `display: inline;` for inline components).
 * - Lowers native CSS Nesting (`& .child`) first so nested rules never double-prefix.
 * - Recursively rejects `html`, `body`, and `:root` selectors anywhere (including inside `:is/:where/:not/:has`).
 * - Rewrites `:host` / `:host(<sel>)` and prefixes selectors inside top-level, `@media`, `@supports`,
 *   and `@container` blocks while automatically skipping `@keyframes` and `@font-face`.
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

  verifyStylesheetSecurity(options.css, options.file);

  const filename = options.file ?? `${hostTag}.css`;
  // Pass 1: Flatten native CSS Nesting (`&`) before top-level selector prefixing
  const flattened = transform({
    filename,
    code: Buffer.from(options.css),
    include: Features.Nesting,
    minify: false,
    errorRecovery: false,
  });

  // Pass 2: Recursive global-tag ban + `:host` expansion + `<hostTag>` scoping
  const scoped = transform({
    filename,
    code: flattened.code,
    minify: false,
    errorRecovery: false,
    visitor: {
      Selector(sel) {
        return inspectAndRewriteSelector(sel, hostTag, true, options.file);
      },
    },
  });

  const scopedText = Buffer.from(scoped.code).toString("utf8").trim();
  return scopedText.length > 0 ? `${hostBaseRule}\n${scopedText}` : hostBaseRule;
}

/**
 * Deterministically merges ordered CSS layers, minifies & deduplicates them via `lightningcss`,
 * and applies any registered `StyleOptimizer` plugins in ascending priority order.
 */
export async function mergeAndOptimizeStylesheets(
  layers: readonly string[],
  optimizers: readonly StyleOptimizer[] = [],
): Promise<string> {
  const joined = layers
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk.length > 0)
    .join("\n\n");

  if (joined.length === 0) {
    return "";
  }

  const minified = transform({
    filename: "report.css",
    code: Buffer.from(joined),
    minify: true,
    errorRecovery: false,
  });

  let result = Buffer.from(minified.code).toString("utf8").trim();
  const sortedOptimizers = [...optimizers].sort((a, b) => a.priority - b.priority);
  for (const optimizer of sortedOptimizers) {
    result = await optimizer.optimize(result);
  }
  return result;
}
