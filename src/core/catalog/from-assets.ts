import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { verifyAssetDirectoryAllowlist } from "../assets/allowlist.ts";
import { parseAssetManifest } from "../assets/manifest.ts";
import { LionReportError } from "../errors.ts";
import type { StaticComponentDescriptor } from "../plugins/types.ts";
import { deriveComponentHostTag, scopeComponentStylesheet } from "../render/css-scope.ts";
import { createLockedLiquidEngine, parseLiquidTemplate } from "../render/liquid.ts";
import type {
  ComponentManifest,
  PrimitiveDefinition,
  ReportCatalog,
  ResolvedAsset,
} from "../types.ts";
import { BUILTIN_COMPONENT_EXAMPLES } from "./builtin.ts";
import { createReportCatalog } from "./create.ts";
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
    behaviors: descriptor.behaviors,
    styleCss: descriptor.styleCss,
    hostTag: deriveComponentHostTag(descriptor.id),
  });
}

export interface AssembleResolvedPrimitiveCatalogInput {
  readonly componentAssets: Iterable<ResolvedAsset<ComponentManifest>>;
  readonly staticComponents?: readonly StaticComponentDescriptor[] | undefined;
  readonly validateStylesheets?: boolean | undefined;
}

/**
 * Assembles the active `ReportCatalog` respecting strict 4-tier precedence (`Tier 2 > Tier 3 > Tier 4`),
 * rejecting same-tier collisions (`duplicate-primitive`) and unapproved cross-tier overrides (`component-override-forbidden`).
 */
export async function assembleResolvedPrimitiveCatalog(
  input: AssembleResolvedPrimitiveCatalogInput,
): Promise<ReportCatalog> {
  const assets = [...input.componentAssets];
  const tier4Assets = assets.filter((a) => a.tier === 4);
  const tier3Assets = assets.filter((a) => a.tier === 3);
  const tier2Assets = assets.filter((a) => a.tier <= 2);

  const winners = new Map<string, { readonly tier: number; readonly def: PrimitiveDefinition }>();
  const allowOverrideNames = new Set<string>();

  async function registerAssetList(
    list: readonly ResolvedAsset<ComponentManifest>[],
  ): Promise<void> {
    for (const compAsset of list) {
      const def = await loadPrimitiveFromComponentAsset(
        compAsset,
        BUILTIN_COMPONENT_EXAMPLES[compAsset.manifest.tagName],
      );
      if (input.validateStylesheets === true && def.styleCss !== undefined) {
        const hostTag = def.hostTag ?? deriveComponentHostTag(compAsset.id);
        scopeComponentStylesheet({
          css: def.styleCss,
          hostTag,
          componentKind: def.kind,
          file: join(compAsset.dirPath, "style.css"),
        });
      }
      const existing = winners.get(def.name);
      if (existing !== undefined) {
        if (existing.tier === compAsset.tier) {
          const message = `Duplicate component tagName "<${def.name}>" within tier ${String(compAsset.tier)}`;
          throw new LionReportError({
            code: "duplicate-primitive",
            exitCode: 1,
            message,
            diagnostics: [{ severity: "error", code: "duplicate-primitive", message }],
          });
        }
        if (compAsset.manifest.override !== true) {
          const message = `Component "${compAsset.id}" (<${def.name}>) at tier ${String(compAsset.tier)} overrides tier-${String(existing.tier)} primitive without "override": true`;
          throw new LionReportError({
            code: "component-override-forbidden",
            exitCode: 1,
            message,
            diagnostics: [{ severity: "error", code: "component-override-forbidden", message }],
          });
        }
        allowOverrideNames.add(def.name);
      }
      winners.set(def.name, { tier: compAsset.tier, def });
    }
  }

  // 1. Tier 4 (built-in pure-data components)
  await registerAssetList(tier4Assets);

  // 2. Tier 3 (plugin pure-data assetPacks + programmatic staticComponents)
  await registerAssetList(tier3Assets);
  for (const desc of input.staticComponents ?? []) {
    const def = primitiveFromStaticDescriptor(desc);
    if (
      input.validateStylesheets === true &&
      def.styleCss !== undefined &&
      def.hostTag !== undefined
    ) {
      scopeComponentStylesheet({
        css: def.styleCss,
        hostTag: def.hostTag,
        componentKind: def.kind,
        file: desc.id,
      });
    }
    const existing = winners.get(def.name);
    if (existing !== undefined) {
      if (existing.tier === 3) {
        const message = `Duplicate component tagName "<${def.name}>" within tier 3 ("${desc.id}")`;
        throw new LionReportError({
          code: "duplicate-primitive",
          exitCode: 1,
          message,
          diagnostics: [{ severity: "error", code: "duplicate-primitive", message }],
        });
      }
      if (desc.override !== true) {
        const message = `Static component "${desc.id}" (<${def.name}>) at tier 3 overrides tier-${String(existing.tier)} primitive without "override": true`;
        throw new LionReportError({
          code: "component-override-forbidden",
          exitCode: 1,
          message,
          diagnostics: [{ severity: "error", code: "component-override-forbidden", message }],
        });
      }
      allowOverrideNames.add(def.name);
    }
    winners.set(def.name, { tier: 3, def });
  }

  // 3. Tier 2 (project .lion-report/components/)
  await registerAssetList(tier2Assets);

  return createReportCatalog(
    [...winners.values()].map((entry) => entry.def),
    { allowOverrideNames },
  );
}
