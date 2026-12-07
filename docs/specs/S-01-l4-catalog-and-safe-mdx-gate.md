---
reactor: true
id: S-01
kind: spec
phase: lattice
depends_on: [D-01, R-01]
anchors:
  - path: "src/core/catalog/index.ts"
    co_change: true
  - path: "src/core/catalog/builtin.ts"
    co_change: true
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
# S-01 · L4 7-Primitive Catalog & Safe MDX AST Hard Gate Contract

> Crystallized normative specification from Wayfinder Ticket 02 (`phase: stone`, zero open holes). Governs primitive registration, the built-in 7-primitive catalog, the zero-import Safe MDX AST hard gate, and derived catalog outputs; `lattice` anchors: `src/core/{catalog,gate}` and built-in primitive schemas.

## Catalog Registration & L1 Token Binding

- Every built-in and custom preset/Playground primitive SHALL register via `defineReportPrimitive({ name, kind, description, propsSchema, slots, tokens })`, where `name` matches `/^[A-Z][A-Za-z0-9]*$/`, `propsSchema` is a `.strict()` Zod object, and `tokens` lists renderer-agnostic L1 dot-paths (`colors.*`, `rounded.*`, `spacing.*`, `typography.*`).
- When duplicate primitive names appear in one active catalog, registration SHALL fail with `duplicate-primitive` unless explicitly permitted by cross-tier `AssetResolver` policy (`S-02`).
- Built-in primitives MUST bind only Track A's 12 flat light/dark `DESIGN.md` color keys, deriving soft fills and borders via native `color-mix(in oklab, ...)` and reading optional `success`/`warning` keys only through CSS fallbacks (`var(--color-success, var(--color-primary))`).

## Built-In 7-Primitive Contract (all `.strict()` Zod objects)

| Primitive | Kind & Slot | Props (`?` optional; enums listed inline) | Consumed L1 `tokens` |
|---|---|---|---|
| `Callout` | `block`, required `default` MD | `tone?: "neutral"\|"info"\|"verdict"\|"caution"\|"danger"` (`"info"`), `title?: str(>=1)` | `colors.{card,foreground,border,muted,primary,accent,destructive}`, `rounded.md`, `spacing.md` |
| `KpiGrid` | `block`, self-closing | `columns?: 2\|3\|4`, `items[1..8]`: `{label,value,delta?,tone?:"neutral"\|"success"\|"caution"\|"danger",note?}.strict()` | `colors.{card,foreground,muted-foreground,border,primary,accent,destructive}`, `typography.{heading,mono}`, `rounded.md`, `spacing.md` |
| `Compare` | `block`, required `default` (GFM `table`) | `caption?: str(>=1)`, `highlight?: int(>=1)`, `compact?: bool` (`false`) | `colors.{card,foreground,muted,muted-foreground,border,primary,accent}`, `rounded.md`, `spacing.{sm,md}` |
| `Timeline` | `block`, self-closing | `items[>=1]`: `{date,title,status?:"done"\|"active"\|"pending"\|"blocked",detail?}.strict()` | `colors.{foreground,muted-foreground,border,primary,accent,destructive}`, `typography.mono`, `spacing.{sm,md}` |
| `Decision` | `block`, required `default` MD | `title: str(>=1)`, `status?: "approved"\|"proposed"\|"rejected"\|"superseded"` (`"approved"`), `date?: str(>=1)`, `owner?: str(>=1)` | `colors.{card,foreground,muted-foreground,border,primary,accent,destructive}`, `rounded.md`, `spacing.md` |
| `Figure` | `block`, self-closing | `src: str(>=1)`, `alt: str(>=1)`, `caption?: str(>=1)`, `source?: str(>=1)`, `width?: "prose"\|"wide"\|"full"` (`"prose"`) | `colors.{card,muted,muted-foreground,border}`, `rounded.md`, `spacing.{sm,md}` |
| `Badge` | `inline`, required short text | `tone?: "neutral"\|"info"\|"success"\|"caution"\|"danger"` (`"neutral"`) | `colors.{muted,muted-foreground,primary,primary-foreground,accent,accent-foreground,destructive,destructive-foreground}`, `rounded.sm`, `spacing.xs` |

- `KpiGrid` item tones SHALL use explicit semantic polarity (`neutral`/`success`/`caution`/`danger`), never implicit `up`/`down` directional polarity.
- `Figure` MUST stay a self-closing media atom pointing at a local relative file (`src`); inline `<svg>` XML inside `.mdx` is forbidden and routes through the `S-02` `load()` media pipeline.

## Safe MDX AST Hard Gate

- Parse-only `unified + remark-parse + remark-mdx` gating MUST execute zero user JavaScript (`R-01` tripwire baseline) and emit structured diagnostics `{ code, message, tag, position }` with unist line/column locations.
- When an input contains `mdxjsEsm` (`import`/`export`), the gate SHALL hard-fail with `mdx-esm-forbidden`.
- When an input contains `mdxFlowExpression` or `mdxTextExpression`, the gate SHALL hard-fail with `mdx-expression-forbidden`.
- When any JSX element carries a `client:*` directive, the gate SHALL hard-fail with `client-directive-forbidden`.
- When any capitalized tag is absent from the active resolved catalog (built-in 7 plus registered preset/Playground assets), production `build` and `check` SHALL hard-fail with `unknown-tag`, listing valid primitive names and registration guidance; zero `strict: false` silent fallback or degraded mode is permitted.

## Lowercase L3 HTML Allowlist & ESTree Literal Props

- Only 10 lowercase L3/text HTML tags are permitted inside `.mdx`: `details`, `summary`, `kbd`, `mark`, `abbr`, `br`, `wbr`, `sub`, `sup`, `hr`, restricted to safe attributes (`open`, `title`, `id`).
- Any other lowercase HTML tag SHALL hard-fail with `html-tag-forbidden`, and any `on*` event attribute SHALL hard-fail with `event-attr-forbidden`.
- Prop values MUST be JSON-compatible ESTree literals (`string`, `number`, `boolean`, `null`, plain `Array`, plain `Object`), unary `±` numeric literals, or JSX boolean shorthand; `undefined`, identifiers, calls, member access, template interpolations, and spreads SHALL fail with `non-literal-prop`.
- When a prop already fails `non-literal-prop` or `client-directive-forbidden`, the gate SHALL suppress redundant follow-on `schema-violation` diagnostics for that prop; otherwise `.strict()` Zod failures SHALL emit `schema-violation`.

## Slot & Nesting Invariants

- When a self-closing primitive (`KpiGrid`, `Timeline`, `Figure`) receives child nodes, the gate SHALL hard-fail with `slot-not-allowed`.
- When a required-slot primitive (`Callout`, `Compare`, `Decision`, `Badge`) has empty children, the gate SHALL hard-fail with `slot-required`.
- When `Compare` lacks a GFM `table` child or `Badge` contains block or nested elements, the gate SHALL hard-fail with `slot-constraint-violation`.
- When any block primitive is nested inside another block primitive, the gate SHALL hard-fail with `nested-block-primitive-forbidden`; inline `Badge` and allowlisted L3 elements (such as `<details>`) inside block slots remain permitted.

## Derived Catalog Outputs & CLI Surface

- `src/core/` SHALL export pure helpers `formatCatalogPrompt(catalog, filter?)` and `exportCatalogJsonSchema(catalog, filter?)`, generating Draft 2020-12 JSON Schema directly via Zod v4 native `z.toJSONSchema()` with zero third-party schema converters.
- `formatCatalogPrompt` SHALL emit a deterministic compact Markdown card containing a 3-line `.md`/`.mdx` rule header followed by ordered primitive cards (name/purpose, props signature, slot rule, one minimal valid `.mdx` example).
- `exportCatalogJsonSchema` SHALL emit `{ "$schema": "https://json-schema.org/draft/2020-12/schema", "catalogVersion": 1, "primitives": { "<Name>": { "kind", "description", "slots", "tokens", "props" } } }`.
- The CLI SHALL expose `lion-report catalog [--prompt | --json-schema] [--primitive <Name>]` with mutually exclusive format flags, `--prompt` as default, and pure stdout output.
