import { z } from "zod";
import { ASSET_REF_RE } from "../config/schema.ts";
import { LionReportError } from "../errors.ts";
import { CANONICAL_L1_BEHAVIOR_ORDER } from "../render/behaviors.ts";
import type { AssetManifest } from "../types.ts";

const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const SCOPED_ASSET_ID_RE = /^@[a-z0-9-]+\/[a-z][a-z0-9-]*$/;
const PASCAL_TAG_RE = /^[A-Z][A-Za-z0-9]*$/;
const TOKEN_NAMESPACES = ["colors.", "rounded.", "spacing.", "typography."] as const;

const ScopedAssetIdSchema = z
  .string()
  .regex(SCOPED_ASSET_ID_RE, 'must be scoped "@scope/kebab-name"');

const L1BehaviorSchema = z.enum(CANONICAL_L1_BEHAVIOR_ORDER);

const TokenPathSchema = z
  .string()
  .min(1)
  .refine((tok) => TOKEN_NAMESPACES.some((ns) => tok.startsWith(ns)), {
    message: `must be an L1 token dot-path starting with ${TOKEN_NAMESPACES.join(", ")}`,
  });

const EnginesSchema = z
  .object({
    lionReport: z.string().min(1),
    tokenContract: z.literal("0.1"),
  })
  .strict();

const DerivedFromSchema = z
  .object({
    id: ScopedAssetIdSchema,
    version: z.string().regex(SEMVER_RE, "must be semver MAJOR.MINOR.PATCH"),
    source: z.string().min(1).optional(),
  })
  .strict();

const ManifestCommonFields = {
  schemaVersion: z.literal("0.1"),
  id: ScopedAssetIdSchema,
  version: z.string().regex(SEMVER_RE, "must be semver MAJOR.MINOR.PATCH"),
  description: z.string().min(1),
  license: z.string().min(1),
  author: z.string().min(1),
  engines: EnginesSchema,
  derivedFrom: DerivedFromSchema.optional(),
};

export const ThemeManifestSchema = z
  .object({
    ...ManifestCommonFields,
    kind: z.literal("theme"),
  })
  .strict();

export const TemplateManifestSchema = z
  .object({
    ...ManifestCommonFields,
    kind: z.literal("template"),
    defaultToc: z.boolean(),
    defaultTheme: z
      .string()
      .regex(ASSET_REF_RE, 'must be "@scope/kebab-name" or bare "kebab-name"')
      .optional(),
    requires: z
      .object({
        components: z.array(ScopedAssetIdSchema).optional(),
      })
      .strict()
      .optional(),
    behaviors: z.array(L1BehaviorSchema).optional(),
  })
  .strict();

export const ComponentManifestSchema = z
  .object({
    ...ManifestCommonFields,
    kind: z.literal("component"),
    tagName: z.string().regex(PASCAL_TAG_RE, "must be PascalCase"),
    componentKind: z.enum(["block", "inline"]),
    slots: z.enum(["none", "markdown", "gfm-table", "inline-text"]),
    tokens: z.array(TokenPathSchema),
    behaviors: z.array(L1BehaviorSchema).optional(),
    override: z.boolean().optional(),
  })
  .strict();

export const AssetManifestSchema = z.discriminatedUnion("kind", [
  ThemeManifestSchema,
  TemplateManifestSchema,
  ComponentManifestSchema,
]);

export function extractAssetShortName(scopedId: string): string {
  const slashIdx = scopedId.indexOf("/");
  return slashIdx >= 0 ? scopedId.slice(slashIdx + 1) : scopedId;
}

function manifestError(message: string, source?: string): LionReportError {
  return new LionReportError({
    code: "asset-manifest-invalid",
    exitCode: 1,
    message,
    diagnostics: [{ severity: "error", code: "asset-manifest-invalid", message, file: source }],
  });
}

export function parseAssetManifest(jsonText: string, source?: string): AssetManifest {
  let data: unknown;
  try {
    data = JSON.parse(jsonText);
  } catch (error) {
    throw manifestError(
      `Malformed manifest JSON${source === undefined ? "" : ` at ${source}`}: ${error instanceof Error ? error.message : String(error)}`,
      source,
    );
  }
  const parsed = AssetManifestSchema.safeParse(data);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.map(String).join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw manifestError(
      `Invalid asset manifest${source === undefined ? "" : ` at ${source}`} — ${detail}`,
      source,
    );
  }
  return parsed.data;
}
