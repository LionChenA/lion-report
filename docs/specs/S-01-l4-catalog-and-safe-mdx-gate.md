---
reactor: true
kind: spec
phase: lattice
---
# S-01 · L4 Isomorphic 7-Primitive Catalog & Safe MDX AST Hard Gate Contract

> Normative specification governing isomorphic Draft 2020-12 primitive registration, the built-in 7-primitive Light DOM `<lr-*>` catalog, the zero-import Safe MDX AST hard gate, and derived catalog outputs (`lattice` anchors: `src/core/{catalog,gate}` and `assets/components/*`). ^s01f10
> Upstream basis: [basis:: [[D-01-primitives-and-safe-mdx#^d01f10]]] · [basis:: [[D-05-oss-asset-model-trust-and-hermetic-project#^d05f10]]] · [basis:: [[R-01-node24-empirical-probe#^r01f10]]] · [basis:: [[R-02-vanilla-pipeline-probe#^r02f10]]]

## Isomorphic Catalog Registration, `Ajv2020` Validation & L1 Token Binding

- Every pure-data component asset (`assets/components/<Name>/`, plugin `assetPacks`, or `.lion-report/components/`) and programmatic `staticComponent` SHALL register through `defineReportPrimitive({ name, id?, kind, description, jsonSchema | propsSchema, slots, tokens, behaviors? })` (`name` matching `/^[A-Z][A-Za-z0-9]*$/`, `tokens` listing `colors.*`, `rounded.*`, `spacing.*`, `typography.*`) and assemble in `Tier 4 -> Tier 3 -> Tier 2` order, rejecting same-tier collisions (`duplicate-primitive` exit `1`) and overrides lacking `"override": true` (`component-override-forbidden` exit `1`) [anchors:: [src/core/catalog/index.ts](src/core/catalog/index.ts)] ^s01a01
- `BUILTIN_PRIMITIVES` SHALL load directly from `assets/components/*/{manifest.json,schema.json,template.liquid,style.css}` as pure data with zero duplicated TypeScript prop schemas, converting programmatic Zod `propsSchema` inputs automatically to Draft 2020-12 `jsonSchema` via `z.toJSONSchema()` [anchors:: [src/core/catalog/builtin.ts](src/core/catalog/builtin.ts)] ^s01a02
- Runtime JSX literal prop validation and default population SHALL execute uniformly through `Ajv2020` (`useDefaults: true`, `additionalProperties: false`) over `jsonSchema` without mutating caller inputs [anchors:: [src/core/catalog/validator.ts](src/core/catalog/validator.ts)] ^s01a03
- Primitives MUST bind only Track A's 12 flat light/dark `DESIGN.md` semantic color keys, deriving soft fills and borders via native `color-mix(in oklab, ...)` and reading optional `success`/`warning` keys only via CSS fallbacks (`var(--color-success, var(--color-primary))`).

## Built-In 7-Primitive Contract (Draft 2020-12 `additionalProperties: false`)

| Primitive (`id` / host tag) | Kind & Slot | Props (`?` optional; defaults in parens) | Consumed L1 `tokens` |
|---|---|---|---|
| `Callout` (`@lion-report/callout` / `<lr-callout>`) | `block`, `markdown` | `tone?: "neutral"\|"info"\|"verdict"\|"caution"\|"danger"` (`"info"`), `title?: str(>=1)` | `colors.{card,foreground,border,muted,primary,accent,destructive}`, `rounded.md`, `spacing.md` |
| `KpiGrid` (`@lion-report/kpi-grid` / `<lr-kpi-grid>`) | `block`, `none` | `columns?: 2\|3\|4`, `items[1..8]`: `{label,value,delta?,tone?:"neutral"\|"success"\|"caution"\|"danger",note?}` | `colors.{card,foreground,muted-foreground,border,primary,accent,destructive}`, `typography.{heading,mono}`, `rounded.md`, `spacing.md` |
| `Compare` (`@lion-report/compare` / `<lr-compare>`) | `block`, `gfm-table` | `caption?: str(>=1)`, `highlight?: int(>=1)`, `compact?: bool` (`false`), `sortable?: bool` (`false`) | `colors.{card,foreground,muted,muted-foreground,border,primary,accent}`, `rounded.md`, `spacing.{sm,md}` |
| `Timeline` (`@lion-report/timeline` / `<lr-timeline>`) | `block`, `none` | `items[>=1]`: `{date,title,status?:"done"\|"active"\|"pending"\|"blocked",detail?}` | `colors.{foreground,muted-foreground,border,primary,accent,destructive}`, `typography.mono`, `spacing.{sm,md}` |
| `Decision` (`@lion-report/decision` / `<lr-decision>`) | `block`, `markdown` | `title: str(>=1)`, `status?: "approved"\|"proposed"\|"rejected"\|"superseded"` (`"approved"`), `date?: str(>=1)`, `owner?: str(>=1)` | `colors.{card,foreground,muted-foreground,border,primary,accent,destructive}`, `rounded.md`, `spacing.md` |
| `Figure` (`@lion-report/figure` / `<lr-figure>`) | `block`, `none` | `src: str(>=1)`, `alt: str(>=1)`, `caption?: str(>=1)`, `source?: str(>=1)`, `width?: "prose"\|"wide"\|"full"` (`"prose"`) | `colors.{card,muted,muted-foreground,border}`, `rounded.md`, `spacing.{sm,md}` |
| `Badge` (`@lion-report/badge` / `<lr-badge>`) | `inline`, `inline-text` | `tone?: "neutral"\|"info"\|"success"\|"caution"\|"danger"` (`"neutral"`) | `colors.{muted,muted-foreground,primary,primary-foreground,accent,accent-foreground,destructive,destructive-foreground}`, `rounded.sm`, `spacing.xs` |

- `KpiGrid` item tones SHALL use explicit semantic polarity (`neutral`/`success`/`caution`/`danger`), never implicit `up`/`down` directional polarity.
- `Compare` declares `behaviors: ["sort-table"]` in `manifest.json` and emits `data-lr-behavior="sort-table"` only when `sortable={true}` (`emitted ⊆ declared`, injecting zero script bytes when `sortable` is `false`).
- `Figure` MUST stay a self-closing media atom pointing at a local relative file (`src`); inline `<svg>` XML inside `.mdx` is forbidden and routes through the `S-02` media pipeline.

## Safe MDX AST Hard Gate & Syntax Extensions

- Parse-only `unified + remark-parse + remark-gfm + syntaxExtensions` (`.md` pure CommonMark/GFM mode) and `+ remark-mdx` (`.mdx` controlled primitive mode) gating MUST execute zero user JavaScript (`R-01` tripwire baseline), emit structured 1-indexed diagnostics `{ severity, code, message, tag?, line?, column?, hint? }`, and catch malformed `.mdx` JSX/Acorn syntax as `mdx-syntax-error` (`exitCode: 1`) [anchors:: [src/core/gate/index.ts](src/core/gate/index.ts)] ^s01a04

- Mounted `SyntaxExtension` plugins (such as `remark-math` from `builtinKatexPlugin`) run before `remark-mdx`; when unmounted (`features.katex: false`), `$...$` remains plain text and bare `{...}` in `.mdx` fails the gate.
- `mdxjsEsm` (`import`/`export`) SHALL hard-fail with `mdx-esm-forbidden`; `mdxFlowExpression` and `mdxTextExpression` SHALL hard-fail with `mdx-expression-forbidden`; any `client:*` attribute SHALL hard-fail with `client-directive-forbidden`.
- Any capitalized tag absent from the active resolved catalog SHALL hard-fail with `unknown-tag`, listing valid primitive names and registration guidance with zero silent fallback.

## Lowercase L3 HTML Allowlist, ESTree Literal Props & Slot Invariants

- In `.mdx` mode, only 10 lowercase L3/text HTML tags (`details`, `summary`, `kbd`, `mark`, `abbr`, `br`, `wbr`, `sub`, `sup`, `hr` with `open`/`title`/`id`) are permitted—rejecting other lowercase tags (`html-tag-forbidden`), disallowed attributes (`html-attr-forbidden`), `client:*` directives (`client-directive-forbidden`), and `on*` handlers (`event-attr-forbidden`)—while primitive props MUST be JSON-compatible ESTree literals, unary `±` numbers, or JSX boolean shorthands (`non-literal-prop`) [anchors:: [src/core/gate/jsx.ts](src/core/gate/jsx.ts)] ^s01a05
- In `.md` mode, raw `html` nodes strip HTML comments and scan every tag across single- and multi-line HTML blocks case-insensitively against the 10-tag L3 allowlist (`open`/`title`/`id`), mapping PascalCase/catalog tags to `unknown-tag`, other non-L3 tags (including `<DIV>`/`<SCRIPT>`) to `html-tag-forbidden`, `client:*` to `client-directive-forbidden`, `on*` to `event-attr-forbidden`, and other attributes on L3 tags to `html-attr-forbidden` [anchors:: [src/core/gate/html.ts](src/core/gate/html.ts)] ^s01a06

- Self-closing primitives (`slots: "none"`) receiving children SHALL fail with `slot-not-allowed`; required-slot primitives without children SHALL fail with `slot-required`.
- `slots: "gfm-table"` without a direct GFM `table` child or `slots: "inline-text"` containing block/nested elements SHALL fail with `slot-constraint-violation`; nesting a block primitive inside another block primitive at any depth SHALL fail with `nested-block-primitive-forbidden`.

## Derived Catalog Outputs & CLI Surface

- `src/core/` SHALL export pure helpers `formatCatalogPrompt(catalog, filter?)` and `exportCatalogJsonSchema(catalog, filter?)` reading directly from each primitive's Draft 2020-12 `jsonSchema`.
- `formatCatalogPrompt` SHALL emit a deterministic compact Markdown card with a 3-line `.md`/`.mdx` rule header followed by ordered primitive cards (name/purpose, props signature with defaults, slot rule, and `.mdx` example).
- `exportCatalogJsonSchema` SHALL emit `{ "$schema": "https://json-schema.org/draft/2020-12/schema", "catalogVersion": 1, "primitives": { "<Name>": { "kind", "description", "slots", "tokens", "props" } } }`.
- `lion-report catalog [--prompt | --json-schema] [--primitive <Name>]` SHALL reject mutually exclusive format flags (`exitCode: 2`), default to `--prompt`, and write pure stdout output.
