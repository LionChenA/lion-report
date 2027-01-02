import { join } from "node:path";
import { getDefaultBuiltinAssetsDir } from "../assets/resolver.ts";
import type { PrimitiveDefinition } from "../types.ts";
import { loadPrimitiveFromComponentDirSync } from "./from-assets.ts";

const CANONICAL_BUILTIN_COMPONENT_ORDER: readonly {
  readonly folder: string;
  readonly example: string;
}[] = [
  {
    folder: "Callout",
    example: '<Callout tone="caution" title="Watch out">Body text.</Callout>',
  },
  {
    folder: "KpiGrid",
    example:
      '<KpiGrid columns={3} items={[{ label: "Build", value: "42s", delta: "-8s", tone: "success" }]} />',
  },
  {
    folder: "Compare",
    example: '<Compare caption="Before vs After">\n| A | B |\n|---|---|\n| 1 | 2 |\n</Compare>',
  },
  {
    folder: "Timeline",
    example: '<Timeline items={[{ date: "2026-12-01", title: "Scaffold", status: "done" }]} />',
  },
  {
    folder: "Decision",
    example:
      '<Decision title="Use Vanilla" status="approved" date="2026-12-01">Rationale.</Decision>',
  },
  {
    folder: "Figure",
    example: '<Figure src="./media/flow.png" alt="Data flow" />',
  },
  {
    folder: "Badge",
    example: 'Status: <Badge tone="success">shipped</Badge>',
  },
];

export const BUILTIN_COMPONENT_EXAMPLES: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(CANONICAL_BUILTIN_COMPONENT_ORDER.map((item) => [item.folder, item.example])),
);

/**
 * Loads all 7 built-in L4 primitives directly from isomorphic `assets/components/<Name>/`
 * (`manifest.json` + Draft 2020-12 `schema.json` + `template.liquid` + `style.css`).
 */
export const BUILTIN_PRIMITIVES: readonly PrimitiveDefinition[] = Object.freeze(
  CANONICAL_BUILTIN_COMPONENT_ORDER.map(({ folder, example }) =>
    loadPrimitiveFromComponentDirSync({
      dirPath: join(getDefaultBuiltinAssetsDir(), "components", folder),
      defaultExample: example,
    }),
  ),
);
