import { readdir, rm } from "node:fs/promises";
import type { Dirent } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { errnoStyleCode } from "../build/fs-utils.ts";

const JOB_PREFIX = "lion-report-job-";
const CACHE_PREFIX = "lion-report-cache-";

export interface CleanTempWorkspacesOptions {
  readonly includeCache?: boolean | undefined;
  readonly tmpRoot?: string | undefined;
}

export interface CleanTempWorkspacesResult {
  readonly removedCount: number;
  readonly removedPaths: readonly string[];
}

function matchesPrefix(name: string, includeCache: boolean): boolean {
  if (name.startsWith(JOB_PREFIX)) return true;
  return includeCache && name.startsWith(CACHE_PREFIX);
}

export async function cleanTempWorkspaces(
  options: CleanTempWorkspacesOptions = {},
): Promise<CleanTempWorkspacesResult> {
  const root = resolve(options.tmpRoot ?? tmpdir());
  const includeCache = options.includeCache ?? false;

  let entries: Dirent[];
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch (error) {
    if (errnoStyleCode(error) === "ENOENT") return { removedCount: 0, removedPaths: [] };
    throw error;
  }

  const targets = entries
    .filter((entry) => matchesPrefix(entry.name, includeCache))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  const removedPaths: string[] = [];
  for (const name of targets) {
    const fullPath = join(root, name);
    await rm(fullPath, { recursive: true, force: true });
    removedPaths.push(fullPath);
  }

  return {
    removedCount: removedPaths.length,
    removedPaths,
  };
}
