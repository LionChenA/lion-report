import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkMdx from "remark-mdx";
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

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkMdx);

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

/** Parse-only MDX pipeline; never evaluates user JavaScript (R-01 tripwire baseline). */
export function parseBody(source: string): MdNode {
  return parser.parse(stripFrontmatter(source));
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
