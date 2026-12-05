---
reactor: true
id: D-01
kind: decision
phase: stone
depends_on: [P-01, R-01]
ack:
  P-01: 8b550bb0e7686f5a
  R-01: 32a6de5baf21b529
---
# D-01 · Architecture and Grill Baseline (Q1-Q12)

> Crystallizes the 2026-12-06 "Grill with Docs" decisions on top of P-01 boundaries and R-01 empirical constraints. Each verdict is binding for Demo v0 specs; deferred topics live in the Roadmap section of P-01, not here.

## D1 · Core-Shell 1A Runtime Architecture

Pure Vanilla core (`src/core/`) owns all report logic; a thin Cordis adapter (`src/cordis/`) hosts the CLI and plugins; Astro is the single renderer binding. Three open-primitive layers: L2 content (standard `.md` + controlled `.mdx`) gated into L4 contracts (7 primitives) bound to L1 tokens. `src/core/` and `assets/` must never `import 'cordis'`; the adapter stays thin glue (`ctx.*.register*` calls), never a second IoC abstraction. The Vanilla escape hatch stays real: core APIs accept plain arrays and return plain data.

## D2 · L2 Input: Standard `.md` + Controlled `.mdx` Zero-Import Gate

Prose reports use standard `.md` (zero escape friction). Structured primitives use controlled `.mdx`: zero imports, components injected solely via the `components` prop catalog, whitelist tags, static-literal props validated by Zod. `remark-directive` (`:::` markers) is formally rejected: not a CommonMark standard, leaks syntax noise in plain readers, and only supports flat string attributes.

## D3 · L4 Catalog: 7 Semantic Primitives

Demo v0 ships exactly 7: `Callout`, `KpiGrid`, `Compare`, `Timeline`, `Decision`, `Figure`, `Badge`. Unknown tags degrade statically (non-strict mode) or fail the build (strict mode). Slide-shaped content is out of Demo v0; Day-1 seams kept (`DESIGN.md` reuse, `@container`, MDAST `---`).

## D4 · Validation Matrix: 2x2 Templates x Themes + External Theme

Built-in matrix: templates `brief` | `research` crossed with themes `editorial` | `technical`, all defined via flat semantic `DESIGN.md` keys. External passthrough: `--theme ./DESIGN.md` loads any compliant palette directly.

## D5 · Media: Basic Local Image Inlining

Local relative-path images inline as `data:` URIs or inline `<svg>` at `load()` time (R-01 verified mechanism; the alternatives are proven insufficient). The ceiling stays minimal; advanced transcoding is a deferred deterministic increment.

## D6 · Bilingual: Dual-File `--alt` Merge

Single language per source file (`lang: zh | en`). `build report.zh.md --alt report.en.md` merges into one HTML with a native `中 / EN` toggle (CSS `[data-lang]` + ~10-line inline script). No interleaved bilingual markup syntax exists in L2.

## D7 · Toolchain

Node 24 + pnpm + TypeScript (strict) + Vitest + Biome/Oxlint. Cordis 4 RC programmatic lifecycle follows R-01 gotchas: no `start()`/`stop()`, `ctx.effect` + `fiber.dispose()`, `cli.execute()` not `executeArgv()`.

## D8 · Skills & Dependency Boundary

Usage state: thin cold-pool skill `~/.agents/packages/lion-report/SKILL.md` only, zero design skills loaded. Dev state: no heavyweight design libraries as repo deps (`impeccable` excluded); the `@google/design.md` CLI and `modern-web-guidance` CLI cover L1 and web-spec knowledge. `impeccable detect` survives only as an optional external 0-token acceptance command.

## D9 · Doc Gating Seam: `wayfinder` -> `git-reactor`

Decisions are made on the gitignored wayfinder map (`.scratch/demo-v0/`) and crystallized one-way into governed `docs/` nodes; `depends_on` edges never point into `.scratch/` or other repos. Every crystallization round ends with `git-reactor check --cohesion` and `ack --all` green.
