import { LionReportError } from "../errors.ts";
import { BUILTIN_PRIMITIVES } from "./builtin.ts";
import type { PrimitiveDefinition, ReportCatalog } from "../types.ts";

export interface CatalogOptions {
  readonly allowOverrideNames?: ReadonlySet<string> | undefined;
}

/** Throws LionReportError `duplicate-primitive` (exitCode 1) on duplicate names unless allowOverrideNames lists them (S-01). */
export function createReportCatalog(
  primitives: readonly PrimitiveDefinition[],
  options?: CatalogOptions,
): ReportCatalog {
  const map = new Map<string, PrimitiveDefinition>();
  for (const def of primitives) {
    const existing = map.get(def.name);
    const mayOverride = options?.allowOverrideNames?.has(def.name) === true;
    if (existing !== undefined && !mayOverride) {
      throw new LionReportError({
        code: "duplicate-primitive",
        exitCode: 1,
        message: `Duplicate primitive name "${def.name}": a primitive with this name is already registered.`,
        hint: "Pass allowOverrideNames to permit cross-tier overrides (S-02 AssetResolver policy).",
      });
    }
    map.set(def.name, def);
  }
  return {
    primitives: map,
    list: () => [...map.values()],
    get: (name) => map.get(name),
    has: (name) => map.has(name),
  };
}

export function createBuiltinCatalog(): ReportCatalog {
  return createReportCatalog(BUILTIN_PRIMITIVES);
}
