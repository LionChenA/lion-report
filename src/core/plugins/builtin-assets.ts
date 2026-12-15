import { join } from "node:path";
import { readdirSync } from "node:fs";
import { getDefaultBuiltinAssetsDir } from "../assets/resolver.ts";
import { isIgnoredOsMetadataFile } from "../assets/allowlist.ts";
import type { PluginAssetContribution } from "./types.ts";

/**
 * Enumerates the 11 built-in pure-data asset directories (`2` themes, `2` templates, `7` components)
 * as Tier-4 `PluginAssetContribution` descriptors for `builtinAssetsPlugin` and standalone Vanilla callers.
 */
export function collectBuiltinAssetContributions(
  builtinRoot: string = getDefaultBuiltinAssetsDir(),
): readonly PluginAssetContribution[] {
  const result: PluginAssetContribution[] = [];
  for (const [kind, folder] of [
    ["theme", "themes"],
    ["template", "templates"],
    ["component", "components"],
  ] as const) {
    const parent = join(builtinRoot, folder);
    const entries = readdirSync(parent, { withFileTypes: true });
    for (const entry of entries) {
      if (
        isIgnoredOsMetadataFile(entry.name) ||
        entry.name.startsWith(".") ||
        !entry.isDirectory()
      ) {
        continue;
      }
      result.push({
        kind,
        dirPath: join(parent, entry.name),
        tier: 4,
      });
    }
  }
  return result;
}
