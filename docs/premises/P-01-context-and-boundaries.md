---
reactor: true
id: P-01
kind: premise
subkind: context
phase: stone
depends_on: []
---
# P-01 · Context and Boundaries

## Mission

High-frequency agent-session information sync outgrew plain Markdown: static HTML reports win on layout density, data comparison, light/dark adaptation, and cross-device reading. Hand-writing full HTML+CSS per report wastes tokens, drifts aesthetically, and produces throwaway pages instead of reusable assets. `lion-report` compiles everyday Markdown reports into deterministic single-file HTML on a small set of open primitives, so style and structure stop being regenerated and start being versioned.

## Target Users

- Primary: this workspace's daily agent-driven report generation (research briefs, grill logs, operations digests) from single Markdown sources.
- Secondary (post-open-source): community authors who contribute and reuse themes, templates, and components under the same contracts.

## Delivery Form (Hard Constraints)

- 100% self-contained single-file `.html`: inline CSS, minimal controlled inline scripts, local images as `data:` URIs or inline `<svg>`, 100% zero-network local font fallback stack. Double-click `file://` offline open with zero external requests.
- No framework islands: zero `client:*` directives and no dynamic async chunks (single-file mode makes them fatal). Interactions come from native HTML/CSS plus a minimal controlled `<script is:inline>` budget.

## Demo v0 Scope (L1-L4, Astro & Vanilla Only)

- L1 Design Tokens: flat semantic `DESIGN.md` palettes with community-neutral names, consumed as CSS custom properties.
- L2 Document AST: standard `.md` for prose plus controlled `.mdx` with a zero-import AST gate for structured primitives.
- L3 Behavior primitives: W3C Open UI native elements only (zero-JS): `<details>`, popovers, dialogs.
- L4 Primitive catalog: renderer-agnostic semantic primitives with typed Props, semantic slots, consumed-token lists, and a closed active-catalog hard gate.
- Engineering base: Node 24 + pnpm + TypeScript (strict) + Vitest + Biome/Oxlint. Renderer: Astro only; core stays pure Vanilla TypeScript and never imports `cordis`.

## Roadmap (Explicitly Out of Demo v0)

- L5 Agent Generative UI streaming protocols (`OpenUI` / `json-render` / `A2UI` / `MCP Apps`): only the "catalog as single source of truth auto-generating prompts" pattern is absorbed now.
- Slide presentation mode: Day-1 seams kept (cross-form `DESIGN.md`, `@container` queries, MDAST `---` frame semantics) so later support needs zero kernel rework.
- Display enhancement plugins: compile-time Mermaid->SVG, KaTeX, remote webfont toggle, complex image transcoding - all deferred as deterministic increments.

## Exclusions

- `AG-UI` (`ag-ui-protocol/ag-ui`) is explicitly unsupported: high-churn realtime event-stream positioning is the wrong fit for static reports.

## Day-0 Open-Source Asset Separation

- Repo naming stays community-neutral (CSS variables and asset protocols carry no personal prefixes) even while the repo path and CLI name start personal.
- Built-in assets live under `assets/{themes,components,templates}/`, each subdirectory self-contained with a `manifest.json` (`schemaVersion: 1`).
- Assets import only public contracts or virtual modules and consume CSS variables; relative-path piercing into `src/core/*` is forbidden.

## Dependency & Skills Discipline

- No heavy design libraries in repo dependencies: `impeccable` and friends stay out; theme acceptance may optionally run the external 0-token `impeccable detect <sample.html>` command outside the repo dependency tree.
- Dev-state knowledge sources are lightweight spec skills: the `modern-web-guidance` CLI and the `@google/design.md` CLI; usage-state sessions load only the thin cold-pool skill.

## Governance Context

This repo is governed by `git-reactor 0.1.0`; only frontmatter-marked (`reactor: true`) `.md` nodes form the contract graph. Planning artifacts stay gitignored under `.scratch/`; the one-way crystallization seam is defined in `AGENTS.md`. The physical repo is managed by `~/agent-usage` for research logs and skill governance, while engineering source lives here.
