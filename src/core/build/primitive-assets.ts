import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { LionReportError } from "../errors.ts";
import { defineReportPrimitive } from "../catalog/index.ts";
import { errnoStyleCode } from "./fs-utils.ts";
import type { PrimitiveDefinition, ResolvedAsset, ComponentManifest } from "../types.ts";

const PrimitiveJsonSchema = z
  .object({
    kind: z.enum(["block", "inline"]).optional(),
    description: z.string().min(1).optional(),
    slots: z.enum(["none", "markdown", "gfm-table", "inline-text"]).optional(),
    tokens: z.array(z.string().min(1)).optional(),
    props: z.record(z.string(), z.string()).optional(),
  })
  .strict();

const PROP_FACTORIES: Readonly<Record<string, () => z.ZodType>> = {
  string: () => z.string(),
  number: () => z.number(),
  boolean: () => z.boolean(),
  unknown: () => z.unknown(),
  any: () => z.unknown(),
  "string[]": () => z.array(z.string()),
  "number[]": () => z.array(z.number()),
  "boolean[]": () => z.array(z.boolean()),
};

function propsSchemaFrom(props: Record<string, string>): z.ZodType {
  const fields: Record<string, z.ZodType> = {};
  for (const [name, keyword] of Object.entries(props)) {
    const factory = PROP_FACTORIES[keyword];
    if (factory === undefined) {
      throw new LionReportError({
        code: "asset-manifest-invalid",
        exitCode: 1,
        message: `primitive.json prop "${name}" uses unknown type keyword "${keyword}" — allowed: ${Object.keys(PROP_FACTORIES).join(", ")}`,
      });
    }
    fields[name] = factory().optional();
  }
  return z.looseObject(fields);
}

function primitiveJsonError(message: string, file: string): LionReportError {
  return new LionReportError({
    code: "asset-manifest-invalid",
    exitCode: 1,
    message,
    diagnostics: [{ severity: "error", code: "asset-manifest-invalid", message, file }],
  });
}

async function readPrimitiveJson(
  asset: ResolvedAsset<ComponentManifest>,
): Promise<z.infer<typeof PrimitiveJsonSchema> | undefined> {
  const path = join(asset.dirPath, "primitive.json");
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    if (errnoStyleCode(error) === "ENOENT") return undefined;
    throw primitiveJsonError(
      `Cannot read ${path}: ${error instanceof Error ? error.message : String(error)}`,
      path,
    );
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw primitiveJsonError(
      `Malformed primitive.json at ${path}: ${error instanceof Error ? error.message : String(error)}`,
      path,
    );
  }
  const parsed = PrimitiveJsonSchema.safeParse(data);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.map(String).join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw primitiveJsonError(`Invalid primitive.json at ${path} — ${detail}`, path);
  }
  return parsed.data;
}

async function primitiveFromAsset(
  asset: ResolvedAsset<ComponentManifest>,
): Promise<PrimitiveDefinition> {
  const spec = (await readPrimitiveJson(asset)) ?? {};
  return defineReportPrimitive({
    name: asset.manifest.name,
    kind: spec.kind ?? "block",
    description: spec.description ?? asset.manifest.description,
    propsSchema: propsSchemaFrom(spec.props ?? {}),
    slots: spec.slots ?? "markdown",
    tokens: spec.tokens ?? [],
  });
}

export async function loadCustomPrimitives(
  components: ReadonlyMap<string, ResolvedAsset<ComponentManifest>>,
): Promise<readonly PrimitiveDefinition[]> {
  const custom = [...components.values()].filter((asset) => asset.tier < 5);
  const loaded: PrimitiveDefinition[] = [];
  for (const asset of custom) loaded.push(await primitiveFromAsset(asset));
  return loaded;
}
