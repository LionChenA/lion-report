import { diag, L3_TAGS } from "./ast.ts";
import type { GateContext, MdNode } from "./ast.ts";

const TAG_NAME_PATTERN = /^<\s*([A-Za-z][A-Za-z0-9-]*)/;
const EVENT_ATTR_PATTERN = /\son[a-zA-Z]+\s*=/;

/** Raw `html` mdast nodes: allowed only for the 10-tag L3 allowlist (S-01). */
export function visitHtmlNode(node: MdNode, ctx: GateContext): void {
  const raw = node.value ?? "";
  const match = TAG_NAME_PATTERN.exec(raw);
  const name = match?.[1];
  if (name === undefined) return;
  if (/^[A-Z]/.test(name)) {
    ctx.diagnostics.push(
      diag(
        "error",
        "unknown-tag",
        `<${name}> is not in the report catalog; raw HTML cannot register primitives.`,
        node,
        { tag: name },
      ),
    );
    return;
  }
  if (L3_TAGS.has(name)) {
    if (EVENT_ATTR_PATTERN.test(raw)) {
      ctx.diagnostics.push(
        diag(
          "error",
          "event-attr-forbidden",
          `Raw HTML <${name}> has an event attribute; on* handlers are forbidden.`,
          node,
          { tag: name },
        ),
      );
    }
    return;
  }
  ctx.diagnostics.push(
    diag(
      "error",
      "html-tag-forbidden",
      `<${name}> is not an allowed HTML tag. Allowed: ${[...L3_TAGS].join(", ")}.`,
      node,
      {
        tag: name,
        hint: "Inline <svg> and other media must route through the Figure primitive and the S-02 media pipeline.",
      },
    ),
  );
}
