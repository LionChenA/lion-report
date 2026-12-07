import { diag, L3_TAGS } from "./ast.ts";
import type { GateContext, MdNode } from "./ast.ts";
import { scanAllowlistAttrs, scanForeignAttrs, scanPrimitiveAttrs } from "./attrs.ts";
import type { PrimitiveDefinition } from "../types.ts";

const BADGE_BLOCK_CHILD_TYPES: ReadonlySet<string> = new Set([
  "mdxJsxFlowElement",
  "mdxJsxTextElement",
  "html",
  "paragraph",
  "heading",
  "table",
  "code",
  "list",
  "blockquote",
  "thematicBreak",
  "mdxjsEsm",
  "mdxFlowExpression",
]);

export function visitElement(
  element: MdNode,
  ctx: GateContext,
  insideBlockPrimitive: boolean,
): void {
  const name = element.name;
  if (typeof name !== "string") return;
  const definition = ctx.catalog.get(name);
  if (definition !== undefined) {
    visitPrimitive(element, definition, ctx, insideBlockPrimitive);
    return;
  }
  if (/^[A-Z]/.test(name)) {
    const validNames = ctx.catalog
      .list()
      .map((d) => d.name)
      .join(", ");
    ctx.diagnostics.push(
      diag(
        "error",
        "unknown-tag",
        `<${name}> is not in the report catalog. Valid primitives: ${validNames}.`,
        element,
        {
          tag: name,
          hint: "Register custom components via defineReportPrimitive() and createReportCatalog(); there is no strict:false fallback.",
        },
      ),
    );
    scanForeignAttrs(element, ctx.diagnostics);
    return;
  }
  if (L3_TAGS.has(name)) {
    scanAllowlistAttrs(element, ctx.diagnostics);
    return;
  }
  ctx.diagnostics.push(
    diag(
      "error",
      "html-tag-forbidden",
      `<${name}> is not an allowed HTML tag. Allowed: ${[...L3_TAGS].join(", ")}.`,
      element,
      {
        tag: name,
        hint: "Inline <svg> and other media must route through the Figure primitive and the S-02 media pipeline.",
      },
    ),
  );
  scanForeignAttrs(element, ctx.diagnostics);
}

function visitPrimitive(
  element: MdNode,
  definition: PrimitiveDefinition,
  ctx: GateContext,
  insideBlockPrimitive: boolean,
): void {
  const scan = scanPrimitiveAttrs(element);
  ctx.diagnostics.push(...scan.diagnostics);

  if (definition.kind === "block" && insideBlockPrimitive) {
    ctx.diagnostics.push(
      diag(
        "error",
        "nested-block-primitive-forbidden",
        `<${definition.name}> is a block primitive nested inside another block primitive.`,
        element,
        {
          tag: definition.name,
        },
      ),
    );
  }

  checkSlots(element, definition, ctx);

  if (definition.name === "Figure") collectFigureMedia(element, scan.extracted, ctx);

  const parsed = definition.propsSchema.safeParse(Object.fromEntries(scan.extracted));
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const firstProp = issue.path.length > 0 ? String(issue.path[0]) : undefined;
      if (firstProp !== undefined && scan.failedProps.has(firstProp)) continue;
      const path = issue.path.map(String).join(".") || "props";
      ctx.diagnostics.push(
        diag(
          "error",
          "schema-violation",
          `<${definition.name}> props: ${path}: ${issue.message}`,
          element,
          { tag: definition.name },
        ),
      );
    }
  }
}

function hasSlotContent(children: readonly MdNode[]): boolean {
  return children.some((child) => !(child.type === "text" && (child.value ?? "").trim() === ""));
}

function checkSlots(element: MdNode, definition: PrimitiveDefinition, ctx: GateContext): void {
  const children = element.children ?? [];
  const name = definition.name;
  if (definition.slots === "none") {
    if (hasSlotContent(children)) {
      ctx.diagnostics.push(
        diag(
          "error",
          "slot-not-allowed",
          `<${name}> is self-closing (slots: none) but has children.`,
          element,
          { tag: name },
        ),
      );
    }
    return;
  }
  if (!hasSlotContent(children)) {
    ctx.diagnostics.push(
      diag(
        "error",
        "slot-required",
        `<${name}> requires children (slot: ${definition.slots}).`,
        element,
        { tag: name },
      ),
    );
    return;
  }
  if (definition.slots === "gfm-table" && !children.some((child) => child.type === "table")) {
    ctx.diagnostics.push(
      diag(
        "error",
        "slot-constraint-violation",
        `<${name}> requires a direct GFM table child.`,
        element,
        { tag: name },
      ),
    );
    return;
  }
  if (name === "Badge") {
    const blocked = children.find((child) => BADGE_BLOCK_CHILD_TYPES.has(child.type));
    if (blocked !== undefined) {
      ctx.diagnostics.push(
        diag(
          "error",
          "slot-constraint-violation",
          `<Badge> allows inline text only; found block or nested element "${blocked.type}".`,
          element,
          { tag: name },
        ),
      );
    }
  }
}

function collectFigureMedia(
  element: MdNode,
  extracted: ReadonlyMap<string, unknown>,
  ctx: GateContext,
): void {
  const src = extracted.get("src");
  if (typeof src !== "string" || src.length === 0) return;
  const alt = extracted.get("alt");
  ctx.media.push({
    kind: "figure",
    src,
    alt: typeof alt === "string" ? alt : "",
    line: element.position?.start?.line,
    column: element.position?.start?.column,
  });
}
