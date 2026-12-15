import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseAssetManifest } from "../assets/manifest.ts";
import { verifyAssetDirectoryAllowlist } from "../assets/allowlist.ts";
import { LionReportError } from "../errors.ts";
import type { StaticComponentDescriptor } from "../plugins/types.ts";
import { deriveComponentHostTag } from "../render/css-scope.ts";
import { createLockedLiquidEngine, parseLiquidTemplate } from "../render/liquid.ts";
import type { ComponentManifest, PrimitiveDefinition, ResolvedAsset } from "../types.ts";
import { defineReportPrimitive } from "./define.ts";
import { compilePrimitiveValidator } from "./validator.ts";

const sharedStaticParseLiquid = createLockedLiquidEngine();

function manifestError(message: string, file?: string): LionReportError {
  return new LionReportError({
    code: "asset-manifest-invalid",
    exitCode: 1,
    message,
    diagnostics: [{ severity: "error", code: "asset-manifest-invalid", message, file }],
  });
}

function parseJsonSchemaObject(
  rawText: string,
  schemaPath: string,
): Readonly<Record<string, unknown>> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    throw manifestError(
      `Malformed schema.json at ${schemaPath}: ${err instanceof Error ? err.message : String(err)}`,
      schemaPath,
    );
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw manifestError(`schema.json root must be a JSON object: ${schemaPath}`, schemaPath);
  }
  return parsed as Readonly<Record<string, unknown>>;
}

export function loadPrimitiveFromComponentDirSync(options: {
  readonly dirPath: string;
  readonly manifest?: ComponentManifest | undefined;
  readonly defaultExample?: string | undefined;
}): PrimitiveDefinition {
  const manifestPath = join(options.dirPath, "manifest.json");
  const parsedManifest =
    options.manifest ?? parseAssetManifest(readFileSync(manifestPath, "utf8"), manifestPath);
  if (parsedManifest.kind !== "component") {
    throw manifestError(
      `Expected component manifest at ${manifestPath}, got kind "${parsedManifest.kind}".`,
      manifestPath,
    );
  }
  verifyAssetDirectoryAllowlist(options.dirPath, "component");

  const schemaPath = join(options.dirPath, "schema.json");
  const jsonSchema = parseJsonSchemaObject(readFileSync(schemaPath, "utf8"), schemaPath);
  compilePrimitiveValidator(jsonSchema, parsedManifest.tagName, "asset-manifest-invalid", 1);

  const templatePath = join(options.dirPath, "template.liquid");
  const templateLiquid = readFileSync(templatePath, "utf8");
  parseLiquidTemplate(sharedStaticParseLiquid, templateLiquid, templatePath);

  const stylePath = join(options.dirPath, "style.css");
  const styleCss = existsSync(stylePath) ? readFileSync(stylePath, "utf8") : undefined;

  return defineReportPrimitive({
    name: parsedManifest.tagName,
    id: parsedManifest.id,
    kind: parsedManifest.componentKind,
    description: parsedManifest.description,
    jsonSchema,
    slots: parsedManifest.slots,
    tokens: parsedManifest.tokens,
    behaviors: parsedManifest.behaviors,
    templateLiquid,
    styleCss,
    hostTag: deriveComponentHostTag(parsedManifest.id),
    example: options.defaultExample,
  });
}

export async function loadPrimitiveFromComponentAsset(
  asset: ResolvedAsset<ComponentManifest>,
  defaultExample?: string,
): Promise<PrimitiveDefinition> {
  const schemaPath = join(asset.dirPath, "schema.json");
  const templatePath = join(asset.dirPath, "template.liquid");
  const stylePath = join(asset.dirPath, "style.css");

  const [schemaText, templateLiquid] = await Promise.all([
    readFile(schemaPath, "utf8"),
    readFile(templatePath, "utf8"),
  ]);
  const jsonSchema = parseJsonSchemaObject(schemaText, schemaPath);
  compilePrimitiveValidator(jsonSchema, asset.manifest.tagName, "asset-manifest-invalid", 1);
  parseLiquidTemplate(sharedStaticParseLiquid, templateLiquid, templatePath);

  let styleCss: string | undefined;
  if (asset.files.includes("style.css")) {
    styleCss = await readFile(stylePath, "utf8");
  }

  return defineReportPrimitive({
    name: asset.manifest.tagName,
    id: asset.id,
    kind: asset.manifest.componentKind,
    description: asset.manifest.description,
    jsonSchema,
    slots: asset.manifest.slots,
    tokens: asset.manifest.tokens,
    behaviors: asset.manifest.behaviors,
    templateLiquid,
    styleCss,
    hostTag: deriveComponentHostTag(asset.id),
    example: defaultExample,
  });
}

export function primitiveFromStaticDescriptor(
  descriptor: StaticComponentDescriptor,
): PrimitiveDefinition {
  compilePrimitiveValidator(descriptor.jsonSchema, descriptor.tagName, "invalid-primitive", 2);
  return defineReportPrimitive({
    name: descriptor.tagName,
    id: descriptor.id,
    kind: descriptor.componentKind,
    description: descriptor.description,
    jsonSchema: descriptor.jsonSchema,
    slots: descriptor.slots,
    tokens: descriptor.tokens,
    styleCss: descriptor.styleCss,
    hostTag: deriveComponentHostTag(descriptor.id),
  });
}
