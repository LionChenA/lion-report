import { diag } from "./ast.ts";
import type { MdNode } from "./ast.ts";
import { extractAttrValue } from "./estree.ts";
import type { JsonValue } from "./estree.ts";
import type { Diagnostic } from "../types.ts";

const CLIENT_PREFIX = "client:";
const EVENT_PATTERN = /^on/i;
const SAFE_HTML_ATTRS: ReadonlySet<string> = new Set(["open", "title", "id"]);

export interface AttrScan {
  readonly extracted: ReadonlyMap<string, JsonValue>;
  readonly failedProps: ReadonlySet<string>;
  readonly diagnostics: Diagnostic[];
}

function isEventAttr(name: string): boolean {
  return EVENT_PATTERN.test(name);
}

export function scanPrimitiveAttrs(element: MdNode): AttrScan {
  const extracted = new Map<string, JsonValue>();
  const failedProps = new Set<string>();
  const diagnostics: Diagnostic[] = [];
  const tag = element.name ?? "";
  for (const attr of element.attributes ?? []) {
    const name = attr.name;
    if (typeof name !== "string") {
      diagnostics.push(
        diag(
          "error",
          "non-literal-prop",
          `<${tag}> has a spread/expression attribute; props must be literal values.`,
          element,
          { tag },
        ),
      );
      continue;
    }
    if (name.startsWith(CLIENT_PREFIX)) {
      failedProps.add(name);
      diagnostics.push(
        diag(
          "error",
          "client-directive-forbidden",
          `<${tag}> carries client directive "${name}"; report primitives are pure static markup.`,
          element,
          { tag: name },
        ),
      );
      continue;
    }
    if (isEventAttr(name)) {
      failedProps.add(name);
      diagnostics.push(
        diag(
          "error",
          "event-attr-forbidden",
          `<${tag}> has event attribute "${name}"; on* handlers are forbidden.`,
          element,
          { tag: name },
        ),
      );
      continue;
    }
    const extraction = extractAttrValue(attr);
    if (extraction.state === "non-literal") {
      failedProps.add(name);
      diagnostics.push(
        diag(
          "error",
          "non-literal-prop",
          `Prop "${name}" of <${tag}> must be a JSON-compatible literal (got ${extraction.reason}).`,
          element,
          { tag: name },
        ),
      );
      continue;
    }
    extracted.set(name, extraction.value);
  }
  return { extracted, failedProps, diagnostics };
}

export function scanAllowlistAttrs(element: MdNode, diagnostics: Diagnostic[]): void {
  const tag = element.name ?? "";
  for (const attr of element.attributes ?? []) {
    const name = attr.name;
    if (typeof name !== "string") {
      diagnostics.push(
        diag(
          "error",
          "non-literal-prop",
          `<${tag}> has a spread/expression attribute; attributes must be literal values.`,
          element,
          { tag },
        ),
      );
      continue;
    }
    if (name.startsWith(CLIENT_PREFIX)) {
      diagnostics.push(
        diag(
          "error",
          "client-directive-forbidden",
          `<${tag}> carries client directive "${name}"; report markup is pure static HTML.`,
          element,
          { tag: name },
        ),
      );
      continue;
    }
    if (isEventAttr(name)) {
      diagnostics.push(
        diag(
          "error",
          "event-attr-forbidden",
          `<${tag}> has event attribute "${name}"; on* handlers are forbidden.`,
          element,
          { tag: name },
        ),
      );
      continue;
    }
    if (!SAFE_HTML_ATTRS.has(name)) {
      diagnostics.push(
        diag(
          "error",
          "html-attr-forbidden",
          `Attribute "${name}" is not allowed on <${tag}>; safe attributes: open, title, id.`,
          element,
          { tag: name },
        ),
      );
      continue;
    }
    const extraction = extractAttrValue(attr);
    if (extraction.state === "non-literal") {
      diagnostics.push(
        diag(
          "error",
          "non-literal-prop",
          `Attribute "${name}" of <${tag}> must be a literal value (got ${extraction.reason}).`,
          element,
          { tag: name },
        ),
      );
    }
  }
}

export function scanForeignAttrs(element: MdNode, diagnostics: Diagnostic[]): void {
  const tag = element.name ?? "";
  for (const attr of element.attributes ?? []) {
    const name = attr.name;
    if (typeof name !== "string") continue;
    if (name.startsWith(CLIENT_PREFIX)) {
      diagnostics.push(
        diag(
          "error",
          "client-directive-forbidden",
          `<${tag}> carries client directive "${name}".`,
          element,
          { tag: name },
        ),
      );
    } else if (isEventAttr(name)) {
      diagnostics.push(
        diag(
          "error",
          "event-attr-forbidden",
          `<${tag}> has event attribute "${name}"; on* handlers are forbidden.`,
          element,
          { tag: name },
        ),
      );
    }
  }
}
