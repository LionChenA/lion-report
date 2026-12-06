---
reactor: true
id: S-03
kind: spec
phase: exploring
depends_on: [D-03, R-01, S-01, S-02]
ack:
  D-03: 4dc541c98474a420
  R-01: 32a6de5baf21b529
  S-01: 53793a1b7e856a32
  S-02: 5b8268a6ea50d1e4
---
# S-03 · Core-Shell 1A CLI, Build Pipeline, Guard & Playground Contract (exploring)

> Integration and runtime specification for Demo v0 (`phase: exploring`, holding the sole remaining Wayfinder hole `T-04`). Intended future `lattice` anchors: `src/{cordis,bin,core/build}` and `src/core/guard`. When `T-04` closes and this node graduates to `stone` alongside frozen `S-01` and `S-02`, the Demo v0 Wayfinder Destination is reached.

## Settled Core-Shell 1A Frame (from `D-03` & `R-01`)

- **Runtime boundary**: `src/core/` pure Vanilla TypeScript (zero `cordis` imports) owns build orchestration and the Single-File Guard; `src/cordis/` acts solely as thin Fiber CLI/plugin glue; `src/bin/vanilla.ts` preserves a real zero-Cordis escape hatch.
- **Empirical runtime pins (`R-01`)**: Node 24 (`v24.22.1`), `astro@7.4.14` (`rolldown-vite`: `vite@8.4.1` + `rolldown@1.3.4`), `@astrojs/mdx@8.1.6`, `cordis@4.0.0-rc.14`, `@cordisjs/cli@5.0.0-rc.0`, `unified@11.0.5`, `remark-parse@11.0.0`, `remark-mdx@3.1.1`, `zod@4.6.7`.
- **Mandatory Astro 7 mechanics (`R-01`)**: programmatic `build()` and `dev()` MUST pass `integrations: [mdx()]`, resolve external `.mdx` through a stable `virtual:external-doc/<name>.mdx` `resolveId` hook to real absolute paths, rewrite local images strictly during `load()` into `<img src="data:...">`, and keep `build.inlineStylesheets: 'always'` with zero `client:*` and no `public/` directory.
- **Mandatory Cordis 4 RC mechanics (`R-01`)**: lifecycle runs through `ctx.effect(acquire -> disposer)` pairs with `await ctx.fiber.dispose()` in `finally` (never `ctx.start()/stop()` or `fiber.state` checks); programmatic callers invoke `cli.execute(new Input.Argv(argv))`; `CliSyntaxError` detection uses `instanceof`; flags declare via `.option()` chains.

## Consumed Upstream Contracts (`S-01` & `S-02`)

- **From `S-01` (L4 Catalog & Gate)**: Safe MDX 5-node AST hard gate (closed active catalog, zero `strict: false` fallback), 10-tag L3 HTML allowlist, ESTree literal validation, 5 slot/nesting invariants, and pure `formatCatalogPrompt` / `exportCatalogJsonSchema` helpers for `lion-report catalog`.
- **From `S-02` (L1 Visual, Policy & Assets)**: 4-level `ReportConfig` precedence, `title`-only `.strict()` Frontmatter, `brief` / `research` skeletons, pure-Vanilla `DESIGN.md` token compiler (`editorial` / `technical` + external `--theme`), dual-file `--alt` bilingual merge, SVG/image `load()` sandbox, and 5-level `AssetResolver`.
- **Usage-state boundary (`D-03`)**: daily agent sessions load only the thin cold-pool skill `~/.agents/packages/lion-report/SKILL.md` (zero design skills) and consume `lion-report catalog` outputs.

## Explicitly Out of Scope (Non-Goals for `S-03`)

- No Astro `client:*` islands, no framework adapters (React/Vue/Svelte/Tailwind/shadcn), and no `public/` static directory in build outputs (`P-01`).
- No Slide mode CLI flags, L5 streaming protocol adapters, or `AG-UI` bridges (`P-01`, `D-01`).
- No heavyweight design libraries (such as `impeccable`) in repository dependencies or runtime CLI hooks (`D-03`).

## Open Hole (grill before `stone`)

- [? T-04: Core-Shell 1A CLI flags/exit codes/--json envelope, src/core vs src/cordis Fiber lifecycle & vanilla escape hatch, virtual-mdx-plugin + load() image rewrite pipeline wiring, single-file Guard rules, / vs /__playground dual-route contract, and cold-pool lion-report SKILL.md boundary]

## Graduation Criteria

1. Wayfinder Ticket `04` resolves `[? T-04]` via HITL grilling and rewrites the hole above into normative EARS sections covering CLI surface, Core/Cordis lifecycle, Astro 7 pipeline wiring, Single-File Guard, Playground dual-route isolation, and cold-pool `SKILL.md` governance.
2. `phase: stone` is set on `S-03` (completing all three Demo v0 specs `S-01`, `S-02`, and `S-03` at `stone`) and `REACTOR_AGENT=1 git-reactor check --cohesion` exits 0 with zero warnings.
3. `REACTOR_AGENT=1 git-reactor ack --all` refreshes digests cleanly across the 9-node DAG.
