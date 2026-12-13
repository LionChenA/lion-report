---
reactor: true
id: D-01
kind: decision
phase: stone
depends_on: [P-01, R-01]
ack:
  P-01: f4ecc298a501940c
  R-01: 32a6de5baf21b529
---
# D-01 · Pillar 1: Open Primitives, Controlled MDX Gate & Closed Catalog

> Crystallizes Pillar 1 architecture verdicts (Grill Q2, Q3, Q8 and Wayfinder Ticket 02) on top of `P-01` boundaries and `R-01` Safe MDX empirical constraints. Governs L2 input syntax, L3 safe HTML, and L4 primitive catalog rules independently of visual themes or runtime wiring.

## Context & Pillar Scope

Daily agent reports mix plain Markdown prose with recurring visual structures such as KPI grids, comparison tables, callouts, timelines, decision records, and figures. Allowing arbitrary JSX or custom shorthand syntax would either break offline determinism, open execution holes, or leak unreadable markup into plain Markdown readers. This pillar locks down the exact L2/L3/L4 authoring boundary and validation contract.

## Verdict 1 · Dual `.md` + Controlled `.mdx` Zero-Import Gate

Pure-prose reports stay standard `.md` with zero escape friction. Reports invoking structured L4 primitives use controlled `.mdx` governed by a parse-only `unified + remark-parse + remark-mdx` gate (`R-01` tripwire-proven zero JS execution):

- `mdxjsEsm` (`import`/`export`), `mdxFlowExpression`, `mdxTextExpression`, and `client:*` directives are unconditionally rejected before rendering.
- Primitives are injected solely through Astro `<Content components={catalog} />`, keeping authoring files free of import boilerplate.
- Primitive props accept only JSON-compatible ESTree literals, unary numeric signs, and JSX boolean shorthand, validated against `.strict()` Zod object schemas.

## Verdict 2 · Closed Active-Catalog Hard Gate & 7 Built-In Primitives

Demo v0 ships exactly 7 built-in semantic primitives: `Callout`, `KpiGrid`, `Compare`, `Timeline`, `Decision`, `Figure`, and `Badge`. Built-in primitives and explicitly registered preset/Playground component assets share one isomorphic `defineReportPrimitive(...)` registration contract and together form the closed active catalog:

- Production `build` and `check` enforce a closed active-catalog hard gate: any capitalized tag outside the active catalog hard-fails (`unknown-tag`), dropping `R-01` Probe B's optional `strict: false` silent fallback.
- Lowercase HTML in `.mdx` is restricted to a 10-tag L3/text allowlist (`details`, `summary`, `kbd`, `mark`, `abbr`, `br`, `wbr`, `sub`, `sup`, `hr`) with safe attributes only.
- Zod v4 native `z.toJSONSchema()` drives deterministic `catalog --prompt` and `catalog --json-schema` outputs directly from the active catalog, so agent prompts never drift from validation rules.

## Rejected Alternatives & Rationale

- **`remark-directive` (`:::`) custom syntax**: rejected because it is not CommonMark/GFM, leaks noisy colon markers in plain readers, and only handles flat string attributes without inventing ad-hoc multi-item syntax.
- **Non-strict silent fallback (`strict: false`)**: rejected because silently degrading unrecognized component tags undermines strict asset governance in unattended agent sessions.
- **Inline `<svg>` XML inside `.mdx` bodies**: rejected in favor of self-closing `Figure` (`src` relative path), keeping `.mdx` readable and funneling all vector safety checks through one pipeline.
- **Slide mode and L5 streaming UI protocols (`OpenUI` / `json-render` / `A2UI` / `MCP Apps`)**: deferred to Roadmap per `P-01`, while preserving Day-1 seams (`DESIGN.md`, `@container`, MDAST `---`, catalog-driven prompt export).

## Consequences & Downstream Binding

- Binds `S-01` (`docs/specs/S-01-l4-catalog-and-safe-mdx-gate.md`) as the single normative spec for `src/core/{catalog,gate}`.
- Future changes to primitive schemas or AST gating propagate strictly to `S-01` and downstream `S-03` integration, leaving `S-02` visual/asset contracts and `I-01` undisturbed.
