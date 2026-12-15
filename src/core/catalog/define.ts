import { LionReportError } from "../errors.ts";
import type { PrimitiveDefinition } from "../types.ts";
import { compilePrimitiveValidator, resolvePrimitiveJsonSchema } from "./validator.ts";

/** L1 token namespaces a primitive may bind (S-01); renderer-agnostic dot-paths. */
const TOKEN_NAMESPACES: readonly string[] = ["colors.", "rounded.", "spacing.", "typography."];

const NAME_PATTERN = /^[A-Z][A-Za-z0-9]*$/;

function invalid(message: string, hint: string): LionReportError {
  return new LionReportError({ code: "invalid-primitive", exitCode: 2, message, hint });
}

/** Registers a primitive (S-01); throws LionReportError `invalid-primitive` (exitCode 2) on bad name/tokens/schema. */
export function defineReportPrimitive(def: PrimitiveDefinition): PrimitiveDefinition {
  if (!NAME_PATTERN.test(def.name)) {
    throw invalid(
      `Invalid primitive name "${def.name}": must match ${NAME_PATTERN.source}.`,
      "Primitive names are PascalCase identifiers, e.g. Callout, KpiGrid.",
    );
  }
  const badToken = def.tokens.find((token) => !TOKEN_NAMESPACES.some((ns) => token.startsWith(ns)));
  if (badToken !== undefined) {
    throw invalid(
      `Invalid token "${badToken}" on primitive "${def.name}": tokens must be dot-paths under ${TOKEN_NAMESPACES.join(" ")}.`,
      "Bind L1 design tokens only, e.g. colors.card, spacing.md.",
    );
  }
  const jsonSchema = resolvePrimitiveJsonSchema(def);
  compilePrimitiveValidator(jsonSchema, def.name, "invalid-primitive", 2);
  return Object.freeze({
    ...def,
    jsonSchema,
    tokens: Object.freeze([...def.tokens]),
  });
}
