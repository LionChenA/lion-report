import { z } from "zod";
import { ASSET_REF_RE } from "../config/schema.ts";
import { LionReportError } from "../errors.ts";

const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const SCOPED_ASSET_ID_RE = /^@[a-z0-9-]+\/[a-z][a-z0-9-]*$/;

const ScopedAssetIdSchema = z
  .string()
  .regex(SCOPED_ASSET_ID_RE, 'must be scoped "@scope/kebab-name"');

const SafeRelativePathSchema = z
  .string()
  .min(1)
  .refine(
    (p) =>
      !p.startsWith("/") &&
      !p.startsWith("\\") &&
      !p.includes("\\") &&
      !/^[A-Za-z]:/.test(p) &&
      !p.split("/").some((seg) => seg === "" || seg === "." || seg === ".."),
    { message: "must be a clean relative POSIX path without leading slash or '..'" },
  );

const SafeFlatFilenameSchema = z
  .string()
  .min(1)
  .refine(
    (name) =>
      !name.includes("/") &&
      !name.includes("\\") &&
      name !== "." &&
      name !== ".." &&
      !name.startsWith("."),
    { message: "must be a flat filename without path separators or leading dot" },
  );

export const RegistryItemSchema = z
  .object({
    id: ScopedAssetIdSchema,
    kind: z.enum(["theme", "component", "template"]),
    version: z.string().regex(SEMVER_RE, "must be semver MAJOR.MINOR.PATCH"),
    description: z.string().min(1),
    path: SafeRelativePathSchema,
    files: z.array(SafeFlatFilenameSchema).min(1),
    engines: z
      .object({
        lionReport: z.string().min(1),
        tokenContract: z.literal("0.1"),
      })
      .strict()
      .optional(),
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
  })
  .strict();

/**
 * `.strict()` `registry.json` (`0.1`) schema (`D-05` Verdict 5).
 * Only atomic `items[]` are supported in `0.1`; multi-asset `bundles[]` stays deferred to `v0.2+`.
 */
export const RegistryIndexSchema = z
  .object({
    schemaVersion: z.literal("0.1"),
    name: z.string().min(1).optional(),
    homepage: z.string().min(1).optional(),
    items: z.array(RegistryItemSchema),
  })
  .strict();

export type RegistryItem = z.infer<typeof RegistryItemSchema>;
export type RegistryIndex = z.infer<typeof RegistryIndexSchema>;

export function parseRegistryIndex(jsonText: string, source?: string): RegistryIndex {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch (err) {
    throw new LionReportError({
      code: "registry-invalid",
      exitCode: 1,
      message: `Malformed registry.json${source === undefined ? "" : ` at ${source}`}: ${err instanceof Error ? err.message : String(err)}`,
      hint: 'Ensure registry.json is valid JSON matching schemaVersion "0.1".',
    });
  }

  const parsed = RegistryIndexSchema.safeParse(raw);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.map(String).join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw new LionReportError({
      code: "registry-invalid",
      exitCode: 1,
      message: `Invalid registry.json${source === undefined ? "" : ` at ${source}`} — ${detail}`,
      hint: 'Ensure registry.json follows schemaVersion "0.1" with atomic items[] only.',
    });
  }

  const seenIds = new Set<string>();
  for (const item of parsed.data.items) {
    if (seenIds.has(item.id)) {
      throw new LionReportError({
        code: "registry-invalid",
        exitCode: 1,
        message: `Duplicate item id "${item.id}" in registry.json${source === undefined ? "" : ` at ${source}`}.`,
      });
    }
    seenIds.add(item.id);
  }

  return parsed.data;
}

const SENSITIVE_QUERY_KEYS: ReadonlySet<string> = new Set([
  "token",
  "access_token",
  "auth",
  "key",
  "apikey",
  "api_key",
  "secret",
  "sig",
  "signature",
  "password",
  "passwd",
]);

/**
 * Strips URL userinfo (`user:pass@`) and auth query parameters before persisting `source`
 * into `.lion-report/lock.json`, preventing credentials from ever leaking into Git.
 */
export function sanitizeSourceForLockfile(rawSource: string): string {
  const trimmed = rawSource.trim();
  if (!/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  try {
    const u = new URL(trimmed);
    u.username = "";
    u.password = "";
    for (const key of [...u.searchParams.keys()]) {
      if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
        u.searchParams.delete(key);
      }
    }
    return u.toString();
  } catch {
    return trimmed;
  }
}

const ENV_PLACEHOLDER_RE = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

/**
 * Interpolates `${ENV_VAR}` placeholders in project `registries` headers strictly during
 * `add`/`update` (never during `check`/`build`), failing fast with `registry-auth-env-missing`.
 */
export function interpolateRegistryHeaders(
  headers: Readonly<Record<string, string>> | undefined,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Record<string, string> {
  if (headers === undefined) return {};
  const resolved: Record<string, string> = {};
  for (const [headerName, rawValue] of Object.entries(headers)) {
    resolved[headerName] = rawValue.replace(ENV_PLACEHOLDER_RE, (_match, varName: string) => {
      const value = env[varName];
      if (value === undefined || value.length === 0) {
        throw new LionReportError({
          code: "registry-auth-env-missing",
          exitCode: 2,
          message: `Registry header "${headerName}" references unset environment variable "\${${varName}}".`,
          hint: `Export ${varName} in your shell before running \`lion-report add\` or \`lion-report update\`.`,
        });
      }
      return value;
    });
  }
  return resolved;
}
