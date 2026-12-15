import { BUILTIN_COMPONENT_EXAMPLES, loadPrimitiveFromComponentAsset } from "../catalog/index.ts";
import type { ComponentManifest, PrimitiveDefinition, ResolvedAsset } from "../types.ts";

/** Loads resolved component assets into `PrimitiveDefinition` records via `schema.json` + `template.liquid`. */
export async function loadCustomPrimitives(
  components: ReadonlyMap<string, ResolvedAsset<ComponentManifest>>,
): Promise<readonly PrimitiveDefinition[]> {
  const loaded: PrimitiveDefinition[] = [];
  for (const asset of components.values()) {
    loaded.push(
      await loadPrimitiveFromComponentAsset(
        asset,
        BUILTIN_COMPONENT_EXAMPLES[asset.manifest.tagName],
      ),
    );
  }
  return loaded;
}
