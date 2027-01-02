import type { SyntaxExtension } from "../plugins/types.ts";
import type { Diagnostic, ReportCatalog } from "../types.ts";
import { diag, tryParseBody } from "./ast.ts";
import type { GateContext, MdNode, MediaRef } from "./ast.ts";
import { visitHtmlNode } from "./html.ts";
import { visitElement } from "./jsx.ts";

export type { MdAttr, MdAttrValue, MdNode, MdPoint, MediaRef, ParseBodyOptions } from "./ast.ts";
export { L3_TAGS, parseBody, stripFrontmatter, tryParseBody } from "./ast.ts";
export { extractAttrValue, type JsonValue, type PropExtraction } from "./estree.ts";

export interface RunGateOptions {
  readonly mode?: "md" | "mdx" | undefined;
  readonly syntaxExtensions?: readonly SyntaxExtension[] | undefined;
}

export interface GateResult {
  readonly ok: boolean;
  readonly diagnostics: readonly Diagnostic[];
  readonly mediaRefs: readonly MediaRef[];
  readonly ast?: MdNode | undefined;
}

function walk(node: MdNode, ctx: GateContext, insideBlockPrimitive: boolean): void {
  switch (node.type) {
    case "mdxjsEsm":
      ctx.diagnostics.push(
        diag(
          "error",
          "mdx-esm-forbidden",
          "MDX ESM import/export is forbidden; the report is a static, dependency-free artifact.",
          node,
          { tag: "mdxjsEsm" },
        ),
      );
      return;
    case "mdxFlowExpression":
    case "mdxTextExpression":
      ctx.diagnostics.push(
        diag(
          "error",
          "mdx-expression-forbidden",
          "JavaScript expressions (`{expr}`) are forbidden; pass literal JSX props instead.",
          node,
          { tag: node.type },
        ),
      );
      return;
    case "mdxJsxFlowElement":
    case "mdxJsxTextElement": {
      visitElement(node, ctx, insideBlockPrimitive);
      const definition = typeof node.name === "string" ? ctx.catalog.get(node.name) : undefined;
      const childInside = insideBlockPrimitive || definition?.kind === "block";
      for (const child of node.children ?? []) walk(child, ctx, childInside);
      return;
    }
    case "html":
      visitHtmlNode(node, ctx);
      return;
    case "heading": {
      if (node.depth === 1) {
        ctx.diagnostics.push(
          diag(
            "warning",
            "body-h1-warning",
            "The body contains a raw level-1 heading; the report title comes from frontmatter/template.",
            node,
          ),
        );
      }
      for (const child of node.children ?? []) walk(child, ctx, insideBlockPrimitive);
      return;
    }
    case "image": {
      if (typeof node.url === "string" && node.url.length > 0) {
        ctx.media.push({
          kind: "markdown-image",
          src: node.url,
          alt: node.alt ?? "",
          line: node.position?.start?.line,
          column: node.position?.start?.column,
        });
      }
      return;
    }
    default:
      for (const child of node.children ?? []) walk(child, ctx, insideBlockPrimitive);
  }
}

/** Safe MDX / CommonMark AST hard gate (S-01): parse-only, zero user-JS execution, unist-positioned diagnostics. */
export function runGate(
  source: string,
  catalog: ReportCatalog,
  options?: RunGateOptions,
): GateResult {
  const parsed = tryParseBody(source, {
    mode: options?.mode,
    syntaxExtensions: options?.syntaxExtensions,
  });
  if (!parsed.ok) {
    return {
      ok: false,
      diagnostics: [parsed.diagnostic],
      mediaRefs: [],
    };
  }
  const ctx: GateContext = { catalog, diagnostics: [], media: [] };
  walk(parsed.root, ctx, false);
  return {
    ok: !ctx.diagnostics.some((d) => d.severity === "error"),
    diagnostics: ctx.diagnostics,
    mediaRefs: ctx.media,
    ast: parsed.root,
  };
}
