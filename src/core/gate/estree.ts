import type { MdAttr } from "./ast.ts";

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

type ParsedExpr =
  | { readonly kind: "literal"; readonly value: string | number | boolean | null }
  | { readonly kind: "array"; readonly elements: readonly ParsedExpr[] }
  | { readonly kind: "object"; readonly entries: readonly (readonly [string, ParsedExpr])[] }
  | { readonly kind: "opaque"; readonly reason: string };

const opaque = (reason: string): ParsedExpr => ({ kind: "opaque", reason });

function keyName(key: object): string | undefined {
  if (!("type" in key) || typeof key.type !== "string") return undefined;
  if (key.type === "Identifier" && "name" in key && typeof key.name === "string") return key.name;
  if (key.type === "Literal" && "value" in key && typeof key.value === "string") return key.value;
  return undefined;
}

/** Structural parse of an ESTree expression node into a JSON-compatible literal tree. */
function parseExpr(raw: object): ParsedExpr {
  if (!("type" in raw) || typeof raw.type !== "string") return opaque("unknown node");
  switch (raw.type) {
    case "Literal": {
      if (!("value" in raw)) return opaque("literal without value");
      const value: unknown = raw.value;
      if (value === null) return { kind: "literal", value: null };
      if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
        return { kind: "literal", value };
      }
      return opaque(
        value instanceof RegExp ? "RegExp literal" : `non-JSON literal (${typeof value})`,
      );
    }
    case "UnaryExpression": {
      if (!("operator" in raw) || (raw.operator !== "+" && raw.operator !== "-"))
        return opaque("unary expression");
      if (!("argument" in raw) || typeof raw.argument !== "object" || raw.argument === null)
        return opaque("unary expression");
      const argument = parseExpr(raw.argument);
      if (argument.kind !== "literal" || typeof argument.value !== "number")
        return opaque("unary over non-numeric literal");
      return { kind: "literal", value: raw.operator === "-" ? -argument.value : argument.value };
    }
    case "ArrayExpression": {
      if (!("elements" in raw) || !Array.isArray(raw.elements)) return opaque("array expression");
      const elements: ParsedExpr[] = [];
      for (const element of raw.elements) {
        if (element === null || typeof element !== "object") return opaque("array hole");
        const parsed = parseExpr(element);
        if (parsed.kind === "opaque") return opaque(`array element: ${parsed.reason}`);
        elements.push(parsed);
      }
      return { kind: "array", elements };
    }
    case "ObjectExpression": {
      if (!("properties" in raw) || !Array.isArray(raw.properties))
        return opaque("object expression");
      const entries: (readonly [string, ParsedExpr])[] = [];
      for (const property of raw.properties) {
        if (typeof property !== "object" || property === null) return opaque("object property");
        if (!("type" in property) || property.type !== "Property")
          return opaque("spread in object");
        if (
          !("key" in property) ||
          !("value" in property) ||
          typeof property.key !== "object" ||
          property.key === null
        )
          return opaque("object property shape");
        if (typeof property.value !== "object" || property.value === null)
          return opaque("object property shape");
        const key = keyName(property.key);
        if (key === undefined) return opaque("computed or non-string key");
        const value = parseExpr(property.value);
        if (value.kind === "opaque") return opaque(`property "${key}": ${value.reason}`);
        entries.push([key, value]);
      }
      return { kind: "object", entries };
    }
    case "Identifier": {
      const name = "name" in raw && typeof raw.name === "string" ? raw.name : "";
      return opaque(name === "undefined" ? "undefined identifier" : `identifier "${name}"`);
    }
    case "TemplateLiteral":
      return opaque("template literal");
    default:
      return opaque(`${raw.type} expression`);
  }
}

function extractValue(expr: ParsedExpr): JsonValue | undefined {
  switch (expr.kind) {
    case "literal":
      return expr.value;
    case "array": {
      const items = expr.elements.map(extractValue);
      return items.every((item) => item !== undefined) ? items : undefined;
    }
    case "object": {
      const object: Record<string, JsonValue> = {};
      for (const [key, value] of expr.entries) {
        const extracted = extractValue(value);
        if (extracted === undefined) return undefined;
        object[key] = extracted;
      }
      return object;
    }
    case "opaque":
      return undefined;
  }
}

function unwrapProgramExpression(estree: unknown): unknown {
  if (
    typeof estree !== "object" ||
    estree === null ||
    !("body" in estree) ||
    !Array.isArray(estree.body)
  )
    return undefined;
  const statement = estree.body[0];
  if (typeof statement !== "object" || statement === null || !("expression" in statement))
    return undefined;
  return statement.expression;
}

export type PropExtraction =
  | { readonly state: "literal"; readonly value: JsonValue }
  | { readonly state: "non-literal"; readonly reason: string };

/** Extracts a JSON literal from an mdxJsxAttribute value (null = JSX boolean shorthand `true`). */
export function extractAttrValue(attr: MdAttr): PropExtraction {
  const value = attr.value;
  if (value === null || value === undefined) return { state: "literal", value: true };
  if (typeof value === "string") return { state: "literal", value };
  const data = value.data;
  const expression =
    data === undefined
      ? undefined
      : "estree" in data
        ? unwrapProgramExpression(data.estree)
        : undefined;
  if (typeof expression !== "object" || expression === null)
    return { state: "non-literal", reason: "empty or malformed expression" };
  const parsed = parseExpr(expression);
  if (parsed.kind === "opaque") return { state: "non-literal", reason: parsed.reason };
  const extracted = extractValue(parsed);
  return extracted === undefined
    ? { state: "non-literal", reason: "unextractable literal" }
    : { state: "literal", value: extracted };
}
