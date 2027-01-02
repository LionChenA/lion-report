---
reactor: true
kind: decision
phase: stone
---
# D-01 · Pillar 1: Open Primitives, Controlled MDX Gate & Closed Catalog

> Crystallizes Pillar 1 architecture verdicts (Grill Q2, Q3, Q8 and Wayfinder Ticket 02) governing L2 input syntax, L3 safe HTML, and L4 primitive catalog rules independently of visual themes or runtime wiring. ^d01f10
> Upstream basis: [basis:: [[P-01-context-and-boundaries#^p01f10]]] · [basis:: [[R-01-node24-empirical-probe#^r01f10]]]


## Context & Pillar Scope

Daily agent reports mix plain Markdown prose with recurring visual structures such as KPI grids, comparison tables, callouts, timelines, decision records, and figures. Allowing arbitrary JSX or custom shorthand syntax would either break offline determinism, open execution holes, or leak unreadable markup into plain Markdown readers. This pillar (as amended by `D-05` for pure-data `0.1` assets) locks down the exact L2/L3/L4 authoring boundary and validation contract.

## Verdict 1 · Pure CommonMark `.md` + Controlled `.mdx` Zero-Import Gate

Pure-prose reports stay standard `.md` (`unified + remark-parse + remark-gfm`, plus optional `remark-math`) with zero escape friction for `<` comparisons, `{}` braces, or autolinks. Reports invoking structured L4 primitives use controlled `.mdx` (`+ remark-mdx`) governed by a parse-only AST gate (`R-01` tripwire-proven zero JS execution):

- `mdxjsEsm` (`import`/`export`), `mdxFlowExpression`, `mdxTextExpression`, and `client:*` directives are unconditionally rejected before rendering.
- Primitives resolve directly from the active 4-tier catalog into Light DOM `<lr-*>` hosts, keeping authoring files free of import boilerplate and framework runtime wrappers.
- Primitive props accept only JSON-compatible ESTree literals, unary numeric signs, and JSX boolean shorthand, validated uniformly via `Ajv2020` against Draft 2020-12 `schema.json`.

## Verdict 2 · Closed Active-Catalog Hard Gate & 7 Built-In Primitives

`lion-report` ships 7 built-in semantic primitives as isomorphic pure-data `manifest 0.1` component assets: `Callout`, `KpiGrid`, `Compare`, `Timeline`, `Decision`, `Figure`, and `Badge`. Built-in, project `.lion-report/`, and Cordis plugin primitives share one `defineReportPrimitive(...)` registration contract (`Tier 2 > Tier 3 > Tier 4`) and form the closed active catalog:

- Production `build` and `check` enforce a closed active-catalog hard gate: any capitalized tag outside the active catalog hard-fails (`unknown-tag`), dropping `R-01` Probe B's optional `strict: false` silent fallback.
- Lowercase HTML across `.mdx` elements and multi-tag `.md` raw HTML blocks is restricted to a 10-tag L3/text allowlist (`details`, `summary`, `kbd`, `mark`, `abbr`, `br`, `wbr`, `sub`, `sup`, `hr`) with safe attributes (`open`, `title`, `id`) only.
- Draft 2020-12 `jsonSchema` (with programmatic Zod `propsSchema` inputs converted automatically via `z.toJSONSchema()`) drives deterministic `catalog --prompt` and `catalog --json-schema` outputs directly from the active catalog.

## Rejected Alternatives & Rationale

- **`remark-directive` (`:::`) custom syntax**: rejected because it is not CommonMark/GFM, leaks noisy colon markers in plain readers, and only handles flat string attributes without inventing ad-hoc multi-item syntax.
- **Forcing `.md` files through `remark-mdx` via regex brace preprocessors**: rejected in `M2.5` because hand-rolled brace escaping breaks valid CommonMark `<` inequalities and autolinks while leaving raw HTML block checks dormant.
- **Non-strict silent fallback (`strict: false`)**: rejected because silently degrading unrecognized component tags undermines strict asset governance in unattended agent sessions.
- **Inline `<svg>` XML inside `.mdx` bodies**: rejected in favor of self-closing `Figure` (`src` relative path), keeping `.mdx` readable and funneling all vector safety checks through one pipeline.
- **Slide mode and L5 streaming UI protocols (`OpenUI` / `json-render` / `A2UI` / `MCP Apps`)**: deferred to Roadmap per `P-01`, while preserving Day-1 seams (`DESIGN.md`, `@container`, MDAST `---`, catalog-driven prompt export).

## Consequences & Downstream Binding

- Binds `S-01` (`docs/specs/S-01-l4-catalog-and-safe-mdx-gate.md`) as the single normative spec for `src/core/{catalog,gate}` and `assets/components/*`.
- Future changes to primitive schemas or AST gating propagate strictly to `S-01` and downstream `S-03` integration, leaving `S-02` visual/asset contracts undisturbed.
