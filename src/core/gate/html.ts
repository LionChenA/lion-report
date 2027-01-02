import { diag, L3_TAGS } from "./ast.ts";
import type { GateContext, MdNode } from "./ast.ts";

const SAFE_HTML_ATTRS: ReadonlySet<string> = new Set(["open", "title", "id"]);
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g;
const HTML_TAG_RE = /<(\/?)\s*([A-Za-z][A-Za-z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
const HTML_ATTR_RE = /([^\s=/]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?/g;

function scanRawTagAttrs(
  tagName: string,
  rawAttrs: string,
  isAllowedTag: boolean,
  node: MdNode,
  ctx: GateContext,
): void {
  const cleaned = rawAttrs.replace(/\/\s*$/, "");
  for (const match of cleaned.matchAll(HTML_ATTR_RE)) {
    const attrName = match[1];
    if (attrName === undefined || attrName.length === 0) continue;
    if (attrName.startsWith("client:")) {
      ctx.diagnostics.push(
        diag(
          "error",
          "client-directive-forbidden",
          `Raw HTML <${tagName}> carries client directive "${attrName}"; report markup is pure static HTML.`,
          node,
          { tag: attrName },
        ),
      );
    } else if (/^on/i.test(attrName)) {
      ctx.diagnostics.push(
        diag(
          "error",
          "event-attr-forbidden",
          `Raw HTML <${tagName}> has event attribute "${attrName}"; on* handlers are forbidden.`,
          node,
          { tag: attrName },
        ),
      );
    } else if (isAllowedTag && !SAFE_HTML_ATTRS.has(attrName.toLowerCase())) {
      ctx.diagnostics.push(
        diag(
          "error",
          "html-attr-forbidden",
          `Attribute "${attrName}" is not allowed on <${tagName}>; safe attributes: open, title, id.`,
          node,
          { tag: attrName },
        ),
      );
    }
  }
}

function isPascalCaseOrCatalogTag(name: string, ctx: GateContext): boolean {
  if (ctx.catalog.has(name)) return true;
  return /^[A-Z]/.test(name) && /[a-z]/.test(name);
}

/**
 * Raw `html` mdast nodes (emitted in pure CommonMark/GFM `.md` mode):
 * strips HTML comments and inspects every tag across single- and multi-line HTML blocks
 * case-insensitively against the 10-tag L3 allowlist and safe attributes (S-01).
 */
export function visitHtmlNode(node: MdNode, ctx: GateContext): void {
  const stripped = (node.value ?? "").replace(HTML_COMMENT_RE, "");
  const line = node.position?.start?.line;
  const reportedBlockedTags = new Set<string>(
    ctx.diagnostics
      .filter((d) => d.line === line && typeof d.tag === "string")
      .map((d) => (d.code === "html-tag-forbidden" ? (d.tag ?? "").toLowerCase() : (d.tag ?? ""))),
  );

  for (const match of stripped.matchAll(HTML_TAG_RE)) {
    const isClosing = match[1] === "/";
    const name = match[2];
    const rawAttrs = match[3] ?? "";
    if (name === undefined) continue;

    const lower = name.toLowerCase();
    if (L3_TAGS.has(lower)) {
      if (!isClosing) scanRawTagAttrs(lower, rawAttrs, true, node, ctx);
      continue;
    }

    if (isPascalCaseOrCatalogTag(name, ctx)) {
      if (!reportedBlockedTags.has(name)) {
        reportedBlockedTags.add(name);
        ctx.diagnostics.push(
          diag(
            "error",
            "unknown-tag",
            `<${name}> cannot be invoked in .md; use .mdx for catalog primitives.`,
            node,
            { tag: name },
          ),
        );
      }
      if (!isClosing) scanRawTagAttrs(name, rawAttrs, false, node, ctx);
      continue;
    }

    if (!reportedBlockedTags.has(lower)) {
      reportedBlockedTags.add(lower);
      ctx.diagnostics.push(
        diag(
          "error",
          "html-tag-forbidden",
          `<${name}> is not an allowed HTML tag. Allowed: ${[...L3_TAGS].join(", ")}.`,
          node,
          {
            tag: name,
            hint: "Inline <svg> and other media must route through the Figure primitive (.mdx) or Markdown images.",
          },
        ),
      );
    }
    if (!isClosing) scanRawTagAttrs(name, rawAttrs, false, node, ctx);
  }
}
