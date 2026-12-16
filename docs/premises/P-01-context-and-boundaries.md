---
reactor: true
kind: premise
subkind: context
phase: stone
---
# P-01 · Context and Boundaries

> Exogenous charter and hard boundaries for `lion-report`: open L1–L4 primitives compiled into deterministic, zero-network single-file HTML. ^p01f10

## Mission

High-frequency agent-session information sync outgrew plain Markdown: static HTML reports win on layout density, data comparison, light/dark adaptation, and cross-device reading. Hand-writing full HTML+CSS per report wastes tokens, drifts aesthetically, and produces throwaway pages instead of reusable assets. `lion-report` compiles everyday Markdown reports into deterministic single-file HTML on a small set of open primitives, so style and structure stop being regenerated and start being versioned.

## Target Users

- Primary: this workspace's daily agent-driven report generation (research briefs, grill logs, operations digests) from single Markdown sources.
- Secondary (post-open-source): community authors who contribute and reuse themes, templates, and components under the same contracts.

## Delivery Form (Hard Constraints)

- 100% self-contained single-file `.html`: inline CSS, deduplicated built-in L1 behavior scripts (`data-lr-behavior-script`), local images as `data:` URIs, on-demand KaTeX `data:font/woff2;base64,...` fonts, 100% zero-network local font fallback stack, and mandatory `<meta http-equiv="Content-Security-Policy">` (`default-src 'none'; connect-src 'none'`). Double-click `file://` offline open with zero external requests.
- No framework islands or arbitrary asset code: zero `client:*` directives, zero dynamic async chunks, and zero build-time `.js`/`.ts` inside shared assets. Interactions come from native HTML/CSS first plus a closed, SHA-256-hashed L1 behavior budget.

## Core Report `0.1` Scope (L1-L4, Pure-JS Vanilla Architecture)

- L1 Design Tokens: flat semantic `DESIGN.md` palettes with community-neutral names, consumed as CSS custom properties.
- L2 Document AST: standard `.md` for prose plus controlled `.mdx` with a zero-import Safe MDX AST gate over a single `unified` pipeline.
- L3 Behavior primitives: W3C Open UI native elements first (`<details>`, `popover`, `<dialog>`, `:has()`) plus 5 pre-bundled, on-demand L1 behaviors (`theme-toggle`, `lang-toggle`, `copy-code`, `tabs`, `sort-table`).

- L4 Primitive catalog: declarative Light DOM `<lr-*>` components rendered via a locked `liquidjs` sandbox and validated via `ajv` JSON Schema Draft 2020-12 (`schema.json`) under a closed active-catalog hard gate.
- Core built-in display (Option A, lazy-loaded, configurable off via `features.*`): `@shikijs/core` + pure-JS regex engine + 25 curated precompiled languages, and `katex` (`htmlAndMathml` with on-demand 20-`woff2` base64 inlining, or `"mathml"` / `false`).
- Engineering base: Node 24 + pnpm workspace + TypeScript (strict) + Vitest + Oxlint/Oxfmt; pure Vanilla TypeScript core (`src/core/` never imports `cordis`, with Astro Demo v0 retired), 5-unit `USS/PSS` storage hygiene enforcing `0` native binaries across `kernel` and `builtin-*` units, and Vite 8 + Lightning CSS (`lion-report:vite-toolchain`) isolating allowlisted N-API bindings strictly to build/dev time with zero impact on offline single-file HTML output.

## Roadmap (Explicitly Out of Core Report `0.1`)

- L5 Agent Generative UI streaming protocols (`OpenUI` / `json-render` / `A2UI` / `MCP Apps`): deferred to `v1.0+` static-projection evaluation; only the catalog-driven prompt generation pattern is absorbed now.
- Slide presentation mode (`D-04`): Day-1 seams kept (`DESIGN.md`, `@container`, `unified` MDAST `---` split); prototype stays isolated on branch `feat/slides` and ships in `v0.2` as experimental `@lion-report/plugin-slides`.
- L2 custom runtime JS (`R-03`, static AST capability gate and `manifest 0.2` `scripts[]`) and heavy optional plugins (ECharts, full 200+ Shiki langs, Sharp image optimization, PDF export, Mermaid, community framework SSR adapters): deferred to `v0.2+`.

## Exclusions

- `AG-UI` (`ag-ui-protocol/ag-ui`) is explicitly unsupported: high-churn realtime event-stream positioning is the wrong fit for static reports.

## Day-0 Open-Source Asset Separation

- Repo naming stays community-neutral (CSS variables, `<lr-*>` tags, and asset protocols carry no personal prefixes).
- Built-in and shared assets use three declarative kinds under `assets/{themes,components,templates}/`, each atomic directory governed by a fixed-filename allowlist and a `.strict()` `manifest.json` (`schemaVersion: "0.1"`).
- Shared assets carry zero build-time code and consume only public token/slot contracts; relative-path piercing into `src/core/*` is forbidden.

## Dependency & Skills Discipline

- No heavy design libraries in repo dependencies: `impeccable` and friends stay out; theme acceptance may optionally run the external 0-token `impeccable detect <sample.html>` command outside the repo dependency tree.
- Dev-state knowledge sources are lightweight spec references (`GoogleChrome/modern-web-guidance-src` and `@google/design.md` CLI); usage-state guidance ships in-repo under `skills/lion-report/` paired with pure-stdout `lion-report agent-guide` (zero writes to `$HOME/.agents/`).

## Governance Context

This repo is governed by `reactor-ts` (`0.1.0`); only frontmatter-marked (`reactor: true`) `.md` nodes form the contract graph against `.reactor/ledger.toml`. Planning artifacts stay gitignored under `.scratch/` (`.scratch/demo-v0/` archived; `.scratch/oss-v0.1/` active); the one-way crystallization seam is defined in `AGENTS.md`, and CI runs `REACTOR_AGENT=1 reactor check --close` when `reactor` is available so external contributors need no local governor binary.
