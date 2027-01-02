import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkMdx from "remark-mdx";
import type { SyntaxExtension } from "../plugins/types.ts";
import type { Diagnostic, DiagnosticSeverity, ReportCatalog } from "../types.ts";

/** Minimal structural view of the mdast/MDX AST; untrusted input, narrowed structurally. */
export interface MdPoint {
  readonly line: number;
  readonly column: number;
}

export interface MdNode {
  readonly type: string;
  readonly position?: { readonly start: MdPoint; readonly end?: MdPoint } | undefined;
  readonly children?: readonly MdNode[] | undefined;
  readonly value?: string | undefined;
  readonly name?: string | null | undefined;
  readonly depth?: number | undefined;
  readonly url?: string | undefined;
  readonly alt?: string | null | undefined;
  readonly title?: string | null | undefined;
  readonly lang?: string | null | undefined;
  readonly meta?: string | null | undefined;
  readonly ordered?: boolean | null | undefined;
  readonly start?: number | null | undefined;
  readonly checked?: boolean | null | undefined;
  readonly align?: readonly (string | null)[] | undefined;
  readonly attributes?: readonly MdAttr[] | undefined;
  readonly data?: { readonly estree?: unknown } | undefined;
}

export type MdAttrValue =
  | string
  | null
  | { readonly type: string; readonly data?: { readonly estree?: unknown } | undefined };

export interface MdAttr {
  readonly type: string;
  readonly name?: string | undefined;
  readonly value?: MdAttrValue | undefined;
}

export interface MediaRef {
  readonly kind: "markdown-image" | "figure";
  readonly src: string;
  readonly alt: string;
  readonly line?: number | undefined;
  readonly column?: number | undefined;
}

export interface GateContext {
  readonly catalog: ReportCatalog;
  readonly diagnostics: Diagnostic[];
  readonly media: MediaRef[];
}

export interface ParseBodyOptions {
  readonly mode?: "md" | "mdx" | undefined;
  readonly syntaxExtensions?: readonly SyntaxExtension[] | undefined;
}

const defaultMdxParser = unified().use(remarkParse).use(remarkGfm).use(remarkMdx);
const defaultMdParser = unified().use(remarkParse).use(remarkGfm);

function buildParser(mode: "md" | "mdx", syntaxExtensions: readonly SyntaxExtension[] | undefined) {
  if (syntaxExtensions === undefined || syntaxExtensions.length === 0) {
    return mode === "md" ? defaultMdParser : defaultMdxParser;
  }
  const proc = unified().use(remarkParse).use(remarkGfm);
  for (const ext of syntaxExtensions) {
    ext.applyParser(proc as unknown as { use: (...args: readonly unknown[]) => unknown });
  }
  return mode === "md" ? proc : proc.use(remarkMdx);
}

/**
 * Blanks (never deletes) a leading YAML frontmatter block so body nodes keep exact
 * 1-indexed mdast positions; remark-mdx otherwise throws on frontmatter braces.
 */
export function stripFrontmatter(source: string): string {
  if (!source.startsWith("---")) return source;
  const lines = source.split("\n");
  for (let i = 1; i < lines.length; i++) {
    if (lines[i]?.trimEnd() === "---") {
      return lines.map((line, idx) => (idx <= i ? "" : line)).join("\n");
    }
  }
  return source;
}

function extractSyntaxErrorLocation(error: unknown): {
  readonly line?: number | undefined;
  readonly column?: number | undefined;
  readonly reason: string;
} {
  const reason = error instanceof Error ? error.message : String(error);
  if (typeof error !== "object" || error === null) {
    return { reason };
  }
  const rec = error as Record<string, unknown>;
  const directLine = typeof rec["line"] === "number" ? rec["line"] : undefined;
  const directCol = typeof rec["column"] === "number" ? rec["column"] : undefined;
  if (directLine !== undefined) {
    return { line: directLine, column: directCol, reason };
  }
  const place = rec["place"];
  if (typeof place === "object" && place !== null) {
    const pRec = place as Record<string, unknown>;
    if (typeof pRec["line"] === "number") {
      return {
        line: pRec["line"],
        column: typeof pRec["column"] === "number" ? pRec["column"] : undefined,
        reason,
      };
    }
    const start = pRec["start"];
    if (typeof start === "object" && start !== null) {
      const sRec = start as Record<string, unknown>;
      if (typeof sRec["line"] === "number") {
        return {
          line: sRec["line"],
          column: typeof sRec["column"] === "number" ? sRec["column"] : undefined,
          reason,
        };
      }
    }
  }
  return { reason };
}

export type TryParseBodyResult =
  | { readonly ok: true; readonly root: MdNode }
  | { readonly ok: false; readonly diagnostic: Diagnostic };

export function tryParseBody(source: string, options?: ParseBodyOptions): TryParseBodyResult {
  const parser = buildParser(options?.mode ?? "mdx", options?.syntaxExtensions);
  try {
    const root = parser.parse(stripFrontmatter(source)) as MdNode;
    return { ok: true, root };
  } catch (err) {
    const loc = extractSyntaxErrorLocation(err);
    return {
      ok: false,
      diagnostic: {
        severity: "error",
        code: "mdx-syntax-error",
        message: `MDX syntax error: ${loc.reason}`,
        line: loc.line,
        column: loc.column,
        hint: "Fix malformed JSX tags, invalid attribute syntax, or unescaped `{` / `}` braces in .mdx.",
      },
    };
  }
}

/** Parse-only CommonMark/GFM (`.md`) or Safe MDX (`.mdx`) pipeline; never evaluates user JavaScript (R-01 tripwire baseline). */
export function parseBody(source: string, options?: ParseBodyOptions): MdNode {
  const parser = buildParser(options?.mode ?? "mdx", options?.syntaxExtensions);
  return parser.parse(stripFrontmatter(source)) as MdNode;
}

/** Lowercase L3/text HTML tags permitted inside `.mdx` (S-01 allowlist of 10). */
export const L3_TAGS: ReadonlySet<string> = new Set([
  "details",
  "summary",
  "kbd",
  "mark",
  "abbr",
  "br",
  "wbr",
  "sub",
  "sup",
  "hr",
]);

export function diag(
  severity: DiagnosticSeverity,
  code: string,
  message: string,
  node: MdNode,
  fields?: { readonly tag?: string | undefined; readonly hint?: string | undefined },
): Diagnostic {
  const start = node.position?.start;
  return {
    severity,
    code,
    message,
    tag: fields?.tag,
    line: start?.line,
    column: start?.column,
    hint: fields?.hint,
  };
}
