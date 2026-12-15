import type { JSONSchema } from "zod/v4/core";
import { LionReportError } from "../errors.ts";
import type { PrimitiveDefinition, PrimitiveKind, ReportCatalog, SlotRule } from "../types.ts";
import { resolvePrimitiveJsonSchema } from "./validator.ts";

type SchemaNode = JSONSchema.JSONSchema;

const JSON_SCHEMA_DIALECT = "https://json-schema.org/draft/2020-12/schema";
const CATALOG_VERSION = 1;

const SLOT_RULES: Record<SlotRule, string> = {
  none: "self-closing; no children allowed",
  markdown: "children required (Markdown flow content)",
  "gfm-table": "children required (exactly one GFM table)",
  "inline-text": "inline children required (phrasing content only)",
};

const PROMPT_RULES: readonly string[] = [
  "1. Write report bodies in `.md`/`.mdx`; use only the catalog primitives below as JSX elements with literal props (string, number, boolean, null, arrays, objects).",
  "2. Forbidden: `import`/`export`, JavaScript expressions (`{expr}`), `client:*` directives, unknown tags, `on*` event attributes, and raw HTML outside the allowlist (details, summary, kbd, mark, abbr, br, wbr, sub, sup, hr).",
  "3. Respect slot rules: `none` primitives are self-closing without children; other primitives require children per their slot rule.",
];

/** Throws LionReportError `unknown-primitive` (exitCode 2) when filterName is not registered. */
function resolve(
  catalog: ReportCatalog,
  filterName: string | undefined,
): readonly PrimitiveDefinition[] {
  if (filterName === undefined) return catalog.list();
  const def = catalog.get(filterName);
  if (def === undefined) {
    throw new LionReportError({
      code: "unknown-primitive",
      exitCode: 2,
      message: `Unknown primitive "${filterName}". Known primitives: ${catalog
        .list()
        .map((d) => d.name)
        .join(", ")}.`,
    });
  }
  return [def];
}

function requiredNames(schema: SchemaNode): ReadonlySet<string> {
  return new Set(Array.isArray(schema.required) ? schema.required : []);
}

function typeWord(schema: SchemaNode | boolean): string {
  if (typeof schema === "boolean") return schema ? "any" : "never";
  if (schema.const !== undefined) return JSON.stringify(schema.const);
  if (Array.isArray(schema.enum)) return schema.enum.map((v) => JSON.stringify(v)).join("|");
  if (Array.isArray(schema.anyOf)) return schema.anyOf.map(typeWord).join("|");
  if (schema.type === "array") {
    const items = Array.isArray(schema.items) ? schema.items[0] : schema.items;
    return `Array<${typeWord(items === undefined || typeof items === "boolean" ? {} : items)}>`;
  }
  if (schema.type === "object") {
    const required = requiredNames(schema);
    const inner = Object.entries(schema.properties ?? {})
      .map(([name, sub]) => `${name}${required.has(name) ? "" : "?"}: ${typeWord(sub)}`)
      .join(", ");
    return `{ ${inner} }`;
  }
  return typeof schema.type === "string" ? schema.type : "unknown";
}

function signature(schema: SchemaNode): string {
  if (typeof schema === "boolean") return schema ? "any" : "none";
  const required = requiredNames(schema);
  const parts = Object.entries(schema.properties ?? {}).map(([name, sub]) => {
    const word = typeWord(sub);
    const deflt =
      typeof sub === "object" && sub.default !== undefined
        ? ` = ${JSON.stringify(sub.default)}`
        : "";
    return `\`${name}${required.has(name) ? "" : "?"}: ${word}${deflt}\``;
  });
  return parts.length > 0 ? parts.join(", ") : "none";
}

export function formatCatalogPrompt(
  catalog: ReportCatalog,
  filterName?: string | undefined,
): string {
  const lines: string[] = [...PROMPT_RULES];
  for (const def of resolve(catalog, filterName)) {
    const example = (def.example ?? `<${def.name} />`).split("\n").map((l) => `  ${l}`);
    const schema = resolvePrimitiveJsonSchema(def) as SchemaNode;
    lines.push(
      "",
      `### ${def.name} — ${def.description}`,
      `- Props: ${signature(schema)}`,
      `- Slot: \`${def.slots}\` — ${SLOT_RULES[def.slots]}`,
      "- Example:",
      "",
      "  ```mdx",
      ...example,
      "  ```",
    );
  }
  return `${lines.join("\n")}\n`;
}

export interface CatalogSchemaEntry {
  readonly kind: PrimitiveKind;
  readonly description: string;
  readonly slots: SlotRule;
  readonly tokens: readonly string[];
  readonly props: SchemaNode;
}

export interface CatalogJsonSchema {
  readonly $schema: string;
  readonly catalogVersion: number;
  readonly primitives: Record<string, CatalogSchemaEntry>;
}

export function exportCatalogJsonSchema(
  catalog: ReportCatalog,
  filterName?: string | undefined,
): CatalogJsonSchema {
  const primitives: Record<string, CatalogSchemaEntry> = {};
  for (const def of resolve(catalog, filterName)) {
    primitives[def.name] = {
      kind: def.kind,
      description: def.description,
      slots: def.slots,
      tokens: [...def.tokens],
      props: resolvePrimitiveJsonSchema(def) as SchemaNode,
    };
  }
  return { $schema: JSON_SCHEMA_DIALECT, catalogVersion: CATALOG_VERSION, primitives };
}
