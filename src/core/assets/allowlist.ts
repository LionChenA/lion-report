import { readdirSync } from "node:fs";
import { LionReportError } from "../errors.ts";

export type PureDataAssetKind = "theme" | "component" | "template";

/** Harmless OS directory metadata files ignored during directory inventory & lock hashing. */
export const IGNORED_OS_METADATA_FILES: ReadonlySet<string> = new Set([".DS_Store", "Thumbs.db"]);

export interface AssetFileAllowlist {
  readonly required: readonly string[];
  readonly optional: readonly string[];
}

export const ASSET_FILE_ALLOWLISTS: Readonly<Record<PureDataAssetKind, AssetFileAllowlist>> = {
  theme: {
    required: ["manifest.json", "DESIGN.md"],
    optional: ["theme.css", "README.md", "LICENSE", "preview.png"],
  },
  component: {
    required: ["manifest.json", "template.liquid", "schema.json"],
    optional: ["style.css", "README.md", "LICENSE", "preview.png"],
  },
  template: {
    required: ["manifest.json", "layout.liquid", "style.css"],
    optional: ["print.css", "starter.mdx", "README.md", "LICENSE", "preview.png"],
  },
};

export function isIgnoredOsMetadataFile(entryName: string): boolean {
  return IGNORED_OS_METADATA_FILES.has(entryName);
}

/**
 * Strictly validates that an asset directory contains ONLY fixed-filename pure-data files
 * permitted for `kind` (ignoring `.DS_Store` and `Thumbs.db`), rejecting subdirectories,
 * symlinks, hidden files, `.js`/`.ts`/`.astro` code, and missing required files.
 *
 * Returns the sorted list of present allowlisted filenames for deterministic hashing.
 */
export function verifyAssetDirectoryAllowlist(
  dirPath: string,
  kind: PureDataAssetKind,
): readonly string[] {
  const rule = ASSET_FILE_ALLOWLISTS[kind];
  const allowedSet = new Set<string>([...rule.required, ...rule.optional]);
  const entries = readdirSync(dirPath, { withFileTypes: true });
  const presentFiles: string[] = [];

  for (const entry of entries) {
    if (isIgnoredOsMetadataFile(entry.name)) {
      continue;
    }

    if (entry.isSymbolicLink() || entry.isDirectory() || !entry.isFile()) {
      throw new LionReportError({
        code: "disallowed-asset-file",
        exitCode: 1,
        message: `Disallowed non-file entry "${entry.name}" inside ${kind} asset directory ${dirPath}.`,
        hint: `Remove "${entry.name}". Shareable ${kind} assets must be flat pure-data directories.`,
      });
    }

    if (!allowedSet.has(entry.name)) {
      throw new LionReportError({
        code: "disallowed-asset-file",
        exitCode: 1,
        message: `Disallowed file "${entry.name}" inside ${kind} asset directory ${dirPath}.`,
        hint: `Allowed files for ${kind}: ${[...rule.required, ...rule.optional].join(", ")}.`,
      });
    }

    presentFiles.push(entry.name);
  }

  const presentSet = new Set(presentFiles);
  for (const req of rule.required) {
    if (!presentSet.has(req)) {
      throw new LionReportError({
        code: "disallowed-asset-file",
        exitCode: 1,
        message: `Missing required file "${req}" in ${kind} asset directory ${dirPath}.`,
        hint: `Add "${req}" to ${dirPath}.`,
      });
    }
  }

  return presentFiles.sort();
}
