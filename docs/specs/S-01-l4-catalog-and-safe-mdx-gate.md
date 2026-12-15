---
reactor: true
id: S-01
kind: spec
phase: lattice
depends_on: [D-01, D-05, R-01, R-02]
anchors:
  - path: "src/core/catalog/index.ts"
    co_change: true
  - path: "src/core/catalog/builtin.ts"
    co_change: true
  - path: "src/core/catalog/validator.ts"
  - path: "src/core/gate/index.ts"
    co_change: true
  - path: "src/core/gate/jsx.ts"
ack:
  D-01: dc3f5ede9f887f87
  R-01: 32a6de5baf21b529
  "src/core/catalog/builtin.ts": c55a584c9167e5a5
  "src/core/catalog/index.ts": 86da8a0ecdbe3592
  "src/core/gate/index.ts": 16f4031d13a840d2
---
# S-01 · L4 Isomorphic 7-Primitive Catalog & Safe MDX AST Hard Gate Contract

> Normative specification governing isomorphic Draft 2020-12 primitive registration, the built-in 7-primitive Light DOM `<lr-*>` catalog, the zero-import Safe MDX AST hard gate, and derived catalog outputs; `lattice` anchors: `src/core/{catalog,gate}` and `assets/components/*`.

## Isomorphic Catalog Registration, `Ajv2020` Validation & L1 Token Binding

- Every pure-data component asset (`assets/components/<Name>/` or `.lion-report/components/`) and programmatic primitive SHALL register through `defineReportPrimitive({ name, id?, kind, description, jsonSchema | propsSchema, slots, tokens, behaviors? })`, where `name` matches `/^[A-Z][A-Za-z0-9]*$/` and `tokens` lists renderer-agnostic L1 dot-paths (`colors.*`, `rounded.*`, `spacing.*`, `typography.*`).
- `BUILTIN_PRIMITIVES` SHALL load directly from `assets/components/*/{manifest.json,schema.json,template.liquid,style.css}` as pure data with zero duplicated TypeScript prop schemas; programmatic callers passing a Zod `propsSchema` convert automatically to Draft 2020-12 `jsonSchema` via `z.toJSONSchema()`.
- Runtime JSX literal prop validation and default population SHALL execute uniformly through `Ajv2020` (`useDefaults: true`, `additionalProperties: false`) over `jsonSchema` without mutating caller inputs.
- Duplicate primitive names within one active catalog SHALL fail with `duplicate-primitive` (`exitCode: 1`) unless explicitly permitted by cross-tier `AssetResolver` override policy (`S-02`).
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

- Parse-only `unified + remark-parse + remark-gfm + syntaxExtensions + remark-mdx` gating MUST execute zero user JavaScript (`R-01` tripwire baseline) and emit structured diagnostics `{ severity, code, message, tag?, line?, column?, hint? }` with 1-indexed locations.
- Any malformed JSX or Acorn expression syntax error thrown during `parseBody()` SHALL be caught and reported as `mdx-syntax-error` (`exitCode: 1`, preserving 1-indexed `line`/`column`), never escaping as an unhandled `exitCode: 3` crash.
- Mounted `SyntaxExtension` plugins (such as `remark-math` from `builtinKatexPlugin`) run before `remark-mdx`; when unmounted (`features.katex: false`), `$...$` remains plain text and bare `{...}` in `.mdx` fails the gate.
- `mdxjsEsm` (`import`/`export`) SHALL hard-fail with `mdx-esm-forbidden`; `mdxFlowExpression` and `mdxTextExpression` SHALL hard-fail with `mdx-expression-forbidden`; any `client:*` attribute SHALL hard-fail with `client-directive-forbidden`.
- Any capitalized tag absent from the active resolved catalog SHALL hard-fail with `unknown-tag`, listing valid primitive names and registration guidance with zero silent fallback.

## Lowercase L3 HTML Allowlist, ESTree Literal Props & Slot Invariants

- Only 10 lowercase L3/text HTML tags are permitted inside `.mdx`: `details`, `summary`, `kbd`, `mark`, `abbr`, `br`, `wbr`, `sub`, `sup`, `hr`, restricted to safe attributes (`open`, `title`, `id`).
- Any other lowercase HTML tag SHALL hard-fail with `html-tag-forbidden`, and any `on*` event attribute SHALL hard-fail with `event-attr-forbidden`.
- Prop values MUST be JSON-compatible ESTree literals (`string`, `number`, `boolean`, `null`, plain `Array`, plain `Object`), unary `±` numeric literals, or JSX boolean shorthand; non-literal expressions SHALL fail with `non-literal-prop` (suppressing redundant `schema-violation` diagnostics on that prop).
- Self-closing primitives (`slots: "none"`) receiving children SHALL fail with `slot-not-allowed`; required-slot primitives without children SHALL fail with `slot-required`.
- `slots: "gfm-table"` without a direct GFM `table` child or `slots: "inline-text"` containing block/nested elements SHALL fail with `slot-constraint-violation`; nesting a block primitive inside another block primitive at any depth SHALL fail with `nested-block-primitive-forbidden`.

## Derived Catalog Outputs & CLI Surface

- `src/core/` SHALL export pure helpers `formatCatalogPrompt(catalog, filter?)` and `exportCatalogJsonSchema(catalog, filter?)` reading directly from each primitive's Draft 2020-12 `jsonSchema`.
- `formatCatalogPrompt` SHALL emit a deterministic compact Markdown card with a 3-line `.md`/`.mdx` rule header followed by ordered primitive cards (name/purpose, props signature with defaults, slot rule, and `.mdx` example).
- `exportCatalogJsonSchema` SHALL emit `{ "$schema": "https://json-schema.org/draft/2020-12/schema", "catalogVersion": 1, "primitives": { "<Name>": { "kind", "description", "slots", "tokens", "props" } } }`.
- `lion-report catalog [--prompt | --json-schema] [--primitive <Name>]` SHALL reject mutually exclusive format flags (`exitCode: 2`), default to `--prompt`, and write pure stdout output.
