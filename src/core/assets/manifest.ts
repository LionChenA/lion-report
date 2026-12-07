import { z } from "zod";
import { LionReportError } from "../errors.ts";
import type { AssetManifest } from "../types.ts";

const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const KEBAB_RE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const PASCAL_RE = /^[A-Z][A-Za-z0-9]*$/;

const SafeRelativePathSchema = z
  .string()
  .min(1)
  .refine(
    (value) =>
      !value.startsWith("/") &&
      !value.startsWith("\\") &&
      !value.split(/[\\/]/).includes("..") &&
      !value.includes("\0"),
    { message: "must be a safe relative path (no leading / or \\, no '..' segments)" },
  );

const ManifestBase = {
  schemaVersion: z.literal(1),
  version: z.string().regex(SEMVER_RE, "must be semver MAJOR.MINOR.PATCH"),
  description: z.string().min(1),
  entry: SafeRelativePathSchema,
};

export const AssetManifestSchema = z.discriminatedUnion("kind", [
  z
    .object({
      ...ManifestBase,
      kind: z.literal("theme"),
      name: z.string().regex(KEBAB_RE, "must be kebab-case"),
      extraCss: SafeRelativePathSchema.optional(),
    })
    .strict(),
  z
    .object({
      ...ManifestBase,
      kind: z.literal("template"),
      name: z.string().regex(KEBAB_RE, "must be kebab-case"),
      defaultToc: z.boolean(),
    })
    .strict(),
  z
    .object({
      ...ManifestBase,
      kind: z.literal("component"),
      name: z.string().regex(PASCAL_RE, "must be PascalCase"),
      override: z.boolean().optional(),
    })
    .strict(),
]);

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
