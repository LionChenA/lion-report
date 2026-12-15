import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { LionReportError } from "../errors.ts";
import { isIgnoredOsMetadataFile } from "./allowlist.ts";
import type { PureDataAssetKind } from "./allowlist.ts";

export type AssetOwnershipState = "builtin" | "synced" | "customized" | "local";

const ScopedAssetIdSchema = z.string().regex(/^@[a-z0-9-]+\/[a-z][a-z0-9-]*$/);
const Sha256DigestSchema = z.string().regex(/^sha256-[0-9a-f]{64}$/);

export const AssetLockEntrySchema = z
  .object({
    kind: z.enum(["theme", "component", "template"]),
    version: z.string().min(1),
    source: z.string().min(1),
    resolvedRef: z.string().min(1).optional(),
    integrity: Sha256DigestSchema,
    files: z.record(z.string().min(1), Sha256DigestSchema).optional(),
  })
  .strict();

export const AssetLockfileSchema = z
  .object({
    schemaVersion: z.literal("0.1"),
    assets: z.record(ScopedAssetIdSchema, AssetLockEntrySchema),
  })
  .strict();

export type AssetLockEntry = z.infer<typeof AssetLockEntrySchema>;
export type AssetLockfile = z.infer<typeof AssetLockfileSchema>;

export function sha256Prefixed(bytes: Uint8Array | string): string {
  const hash = createHash("sha256");
  hash.update(bytes);
  return `sha256-${hash.digest("hex")}`;
}

/**
 * Computes a deterministic directory-level `sha256-<hex>` integrity digest over all non-ignored
 * files inside `dirPath` (sorted lexicographically by filename) alongside per-file digests.
 */
export function computeAssetDirectoryHash(dirPath: string): {
  readonly integrity: string;
  readonly files: Readonly<Record<string, string>>;
} {
  const entries = readdirSync(dirPath, { withFileTypes: true })
    .filter((entry) => entry.isFile() && !isIgnoredOsMetadataFile(entry.name))
    .map((entry) => entry.name)
    .sort();

  const overall = createHash("sha256");
  const fileDigests: Record<string, string> = {};

  for (const filename of entries) {
    const content = readFileSync(join(dirPath, filename));
    const fileHash = sha256Prefixed(content);
    fileDigests[filename] = fileHash;
    overall.update(`${filename}\0${fileHash}\n`, "utf8");
  }

  return {
    integrity: `sha256-${overall.digest("hex")}`,
    files: fileDigests,
  };
}

/** Reads `.lion-report/lock.json` if present, validating timestamp-free `schemaVersion: "0.1"`. */
export function loadProjectAssetLockfile(projectLionReportDir: string): AssetLockfile | undefined {
  const lockPath = join(projectLionReportDir, "lock.json");
  if (!existsSync(lockPath)) {
    return undefined;
  }

  let rawJson: unknown;
  try {
    rawJson = JSON.parse(readFileSync(lockPath, "utf8"));
  } catch (err) {
    throw new LionReportError({
      code: "lockfile-invalid",
      exitCode: 2,
      message: `Failed to parse JSON in ${lockPath}: ${err instanceof Error ? err.message : String(err)}`,
      hint: "Fix JSON syntax in .lion-report/lock.json or re-run `lion-report add`.",
    });
  }

  const parsed = AssetLockfileSchema.safeParse(rawJson);
  if (!parsed.success) {
    throw new LionReportError({
      code: "lockfile-invalid",
      exitCode: 2,
      message: `Invalid .lion-report/lock.json at ${lockPath}: ${parsed.error.issues.map((i) => i.message).join("; ")}`,
      hint: 'Ensure .lion-report/lock.json matches schemaVersion "0.1" with no timestamp or unknown fields.',
    });
  }

  return parsed.data;
}

/**
 * Derives the 4-state asset provenance:
 * - `"builtin"` for Tier-4 built-in assets;
 * - `"synced"` when installed in `.lion-report/` with an entry in `lock.json` whose `integrity` matches disk bytes;
 * - `"customized"` when installed in `.lion-report/` with an entry in `lock.json` whose disk bytes were modified locally;
 * - `"local"` for project/CLI/plugin assets absent from `lock.json` (or after `lion-report assets eject`).
 */
export function deriveAssetOwnershipState(options: {
  readonly assetId: string;
  readonly dirPath: string;
  readonly isBuiltin: boolean;
  readonly lockfile?: AssetLockfile | undefined;
}): {
  readonly state: AssetOwnershipState;
  readonly integrity: string;
} {
  const { integrity } = computeAssetDirectoryHash(options.dirPath);
  if (options.isBuiltin) {
    return { state: "builtin", integrity };
  }

  const locked = options.lockfile?.assets[options.assetId];
  if (locked === undefined) {
    return { state: "local", integrity };
  }

  return {
    state: locked.integrity === integrity ? "synced" : "customized",
    integrity,
  };
}

export interface ProvenanceAssetRecord {
  readonly kind: PureDataAssetKind;
  readonly id: string;
  readonly version: string;
  readonly state: AssetOwnershipState;
}

/**
 * Formats deterministic `<meta name="lion-report-assets" content="...">` provenance string,
 * appending `+local` whenever a locked upstream asset is in `"customized"` state.
 */
export function formatAssetsProvenanceMeta(records: readonly ProvenanceAssetRecord[]): string {
  const kindOrder: Readonly<Record<PureDataAssetKind, number>> = {
    template: 0,
    theme: 1,
    component: 2,
  };

  return [...records]
    .sort((a, b) => {
      const kDiff = kindOrder[a.kind] - kindOrder[b.kind];
      return kDiff !== 0 ? kDiff : a.id.localeCompare(b.id);
    })
    .map((rec) => {
      const suffix = rec.state === "customized" ? "+local" : "";
      return `${rec.kind}=${rec.id}@${rec.version}${suffix}`;
    })
    .join(";");
}
