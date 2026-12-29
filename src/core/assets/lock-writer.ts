import { randomBytes } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { LionReportError } from "../errors.ts";
import type { PureDataAssetKind } from "./allowlist.ts";
import { AssetLockfileSchema } from "./lock-state.ts";
import type { AssetLockEntry, AssetLockfile } from "./lock-state.ts";

const KIND_SUBDIR: Readonly<Record<PureDataAssetKind, string>> = {
  theme: "themes",
  component: "components",
  template: "templates",
};

/**
 * Resolves the canonical Tier-2 project installation directory for a scoped asset ID:
 * `.lion-report/{themes,components,templates}/@scope/<name>`.
 */
export function resolveTier2AssetDir(
  projectLionReportDir: string,
  kind: PureDataAssetKind,
  scopedId: string,
): string {
  const match = /^(@[a-z0-9-]+)\/([a-z][a-z0-9-]*)$/.exec(scopedId);
  if (match === null) {
    throw new LionReportError({
      code: "asset-manifest-invalid",
      exitCode: 1,
      message: `Invalid scoped asset ID "${scopedId}".`,
    });
  }
  const scope = match[1] ?? "";
  const slug = match[2] ?? "";
  return join(projectLionReportDir, KIND_SUBDIR[kind], scope, slug);
}

/**
 * Deterministically serializes and atomically writes `.lion-report/lock.json`
 * (sorted asset keys & sorted file digest keys, strictly timestamp-free `schemaVersion: "0.1"`).
 */
export async function writeProjectAssetLockfile(
  projectLionReportDir: string,
  lockfile: AssetLockfile,
): Promise<string> {
  const sortedAssets: Record<string, AssetLockEntry> = {};
  for (const assetId of Object.keys(lockfile.assets).sort()) {
    const entry = lockfile.assets[assetId];
    if (entry === undefined) continue;
    const sortedFiles =
      entry.files === undefined
        ? undefined
        : Object.fromEntries(
            Object.keys(entry.files)
              .sort()
              .map((k) => [k, entry.files?.[k] as string]),
          );
    sortedAssets[assetId] = {
      kind: entry.kind,
      version: entry.version,
      source: entry.source,
      ...(entry.resolvedRef !== undefined ? { resolvedRef: entry.resolvedRef } : {}),
      integrity: entry.integrity,
      ...(sortedFiles !== undefined ? { files: sortedFiles } : {}),
    };
  }

  const normalized: AssetLockfile = {
    schemaVersion: "0.1",
    assets: sortedAssets,
  };

  const validated = AssetLockfileSchema.safeParse(normalized);
  if (!validated.success) {
    throw new LionReportError({
      code: "lockfile-invalid",
      exitCode: 2,
      message: `Refusing to write invalid .lion-report/lock.json: ${validated.error.issues.map((i) => i.message).join("; ")}`,
    });
  }

  await mkdir(projectLionReportDir, { recursive: true });
  const targetPath = join(projectLionReportDir, "lock.json");
  const tempPath = join(
    projectLionReportDir,
    `.lock.json.tmp-${String(process.pid)}-${randomBytes(4).toString("hex")}`,
  );
  await writeFile(tempPath, `${JSON.stringify(validated.data, null, 2)}\n`, "utf8");
  await rename(tempPath, targetPath);
  return targetPath;
}
