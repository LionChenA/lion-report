import { Ajv2020 } from "ajv/dist/2020.js";
import type { ErrorObject, ValidateFunction } from "ajv/dist/2020.js";
import { z } from "zod";
import { LionReportError } from "../errors.ts";
import type { PrimitiveDefinition } from "../types.ts";

const ajv = new Ajv2020({
  allErrors: true,
  useDefaults: true,
  strict: false,
});

const validatorCache = new WeakMap<object, ValidateFunction>();

export interface PrimitivePropIssue {
  /** Top-level prop name implicated by this issue (used for `failedProps` suppression). */
  readonly propName?: string | undefined;
  readonly path: string;
  readonly message: string;
}

export type PrimitivePropsValidationResult =
  | {
      readonly ok: true;
      readonly data: Record<string, unknown>;
    }
  | {
      readonly ok: false;
      readonly issues: readonly PrimitivePropIssue[];
    };

export function resolvePrimitiveJsonSchema(
  def: Pick<PrimitiveDefinition, "jsonSchema" | "propsSchema">,
): Readonly<Record<string, unknown>> {
  if (def.jsonSchema !== undefined) {
    return def.jsonSchema;
  }
  if (def.propsSchema !== undefined) {
    return z.toJSONSchema(def.propsSchema, { io: "input" }) as Readonly<Record<string, unknown>>;
  }
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {},
    additionalProperties: false,
  };
}

function stripRootId(schema: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const clone: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schema)) {
    if (key === "$id") continue;
    clone[key] = value;
  }
  return clone;
}

export function compilePrimitiveValidator(
  schema: Readonly<Record<string, unknown>>,
  primitiveLabel: string,
  errorCode: "invalid-primitive" | "asset-manifest-invalid" = "invalid-primitive",
  exitCode: 1 | 2 = 2,
): ValidateFunction {
  const cached = validatorCache.get(schema);
  if (cached !== undefined) {
    return cached;
  }

  let compiled: ValidateFunction;
  try {
    compiled = ajv.compile(stripRootId(schema));
  } catch (err) {
    throw new LionReportError({
      code: errorCode,
      exitCode,
      message: `Invalid Draft 2020-12 JSON Schema for primitive "${primitiveLabel}": ${err instanceof Error ? err.message : String(err)}`,
    });
  }
  validatorCache.set(schema, compiled);
  return compiled;
}

function decodePointerSegment(seg: string): string {
  return seg.replaceAll("~1", "/").replaceAll("~0", "~");
}

function formatAjvError(err: ErrorObject): PrimitivePropIssue {
  const segments = err.instancePath
    .split("/")
    .filter((s) => s.length > 0)
    .map(decodePointerSegment);

  if (err.keyword === "additionalProperties") {
    const extra =
      typeof err.params === "object" &&
      err.params !== null &&
      "additionalProperty" in err.params &&
      typeof (err.params as Record<string, unknown>)["additionalProperty"] === "string"
        ? String((err.params as Record<string, unknown>)["additionalProperty"])
        : undefined;
    const fullSegments = extra !== undefined ? [...segments, extra] : segments;
    return {
      propName: fullSegments[0],
      path: fullSegments.join(".") || "props",
      message:
        extra !== undefined
          ? `unrecognized key "${extra}" (additionalProperties: false)`
          : (err.message ?? "additional properties are not allowed"),
    };
  }

  if (err.keyword === "required") {
    const missing =
      typeof err.params === "object" &&
      err.params !== null &&
      "missingProperty" in err.params &&
      typeof (err.params as Record<string, unknown>)["missingProperty"] === "string"
        ? String((err.params as Record<string, unknown>)["missingProperty"])
        : undefined;
    const fullSegments = missing !== undefined ? [...segments, missing] : segments;
    return {
      propName: fullSegments[0],
      path: fullSegments.join(".") || "props",
      message:
        missing !== undefined
          ? `missing required property "${missing}"`
          : (err.message ?? "missing required property"),
    };
  }

  return {
    propName: segments[0],
    path: segments.join(".") || "props",
    message: err.message ?? `failed "${err.keyword}" constraint`,
  };
}

/**
 * Validates extracted JSX literal props against `def.jsonSchema` via `Ajv2020` (`useDefaults: true`),
 * populating default values on a fresh cloned object without mutating `rawProps`.
 */
export function validatePrimitiveProps(
  def: PrimitiveDefinition,
  rawProps: Readonly<Record<string, unknown>>,
): PrimitivePropsValidationResult {
  const schema = resolvePrimitiveJsonSchema(def);
  const validate = compilePrimitiveValidator(schema, def.name);
  const candidate = structuredClone(rawProps) as Record<string, unknown>;
  const valid = validate(candidate);
  if (valid === true) {
    return { ok: true, data: candidate };
  }
  const issues = (validate.errors ?? []).map(formatAjvError);
  return {
    ok: false,
    issues: issues.length > 0 ? issues : [{ path: "props", message: "schema validation failed" }],
  };
}
