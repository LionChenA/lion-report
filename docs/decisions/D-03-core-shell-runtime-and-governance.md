---
reactor: true
id: D-03
kind: decision
phase: stone
depends_on: [P-01, R-01]
ack:
  P-01: 2c97017825c4866a
  R-01: 32a6de5baf21b529
---
# D-03 · Pillar 3: Core-Shell 1A Runtime, Toolchain, Skills & Governance Seam

> Crystallizes Pillar 3 architecture verdicts (Grill Q1, Q7, Q11, Q12, `R-01` Cordis/Astro mechanics, and M1 deep-module DAG granularity) on top of `P-01` boundaries. Governs runtime topology, CLI/plugin orchestration, toolchain, skills hygiene, and workspace governance.

## Context & Pillar Scope

The report factory needs clean plugin and Playground extensibility without locking core report compilation into any IoC framework or bloating daily agent sessions with heavy design libraries. At the same time, its contract graph must split cleanly along real change axes without degenerating into either one monolithic spec or dozens of tiny stubs. This pillar locks down runtime layering, tooling, skill boundaries, and documentation governance.

## Verdict 1 · Core-Shell 1A Architecture & Single-Route Dev Isolation

The repository adopts Core-Shell 1A with Astro 7 as the single static renderer:

- `src/core/` stays 100% pure Vanilla TypeScript owning gate, catalog, token, config, asset resolution, build wiring, and single-file guard logic; it must never `import 'cordis'`.
- `src/cordis/` acts solely as a thin Fiber adapter hosting CLI commands and plugin asset registration, while `src/bin/vanilla.ts` preserves a real zero-Cordis escape hatch accepting plain data.
- `dev` renders the pure isomorphic report directly on `/` (zero `<iframe>`, no `/__playground` route) while workbench controls stay isolated inside an official Astro Dev Toolbar App (`addDevToolbarApp` Shadow DOM, physically absent from `build()`), paired with a Schema-generated bilingual Master Guide & Benchmark (`.lion-report/guide.{zh,en}.mdx`, scaffolded on `init` and auto-synced in `dev`), ensuring zero control chrome leaks into built artifacts.

## Verdict 2 · Toolchain & Cordis 4 RC Lifecycle Discipline

The engineering base is locked to Node 24 + `pnpm` + TypeScript (strict) + `Vitest` + `Biome/Oxlint`. All `src/cordis/` orchestration obeys `R-01` empirical constraints: lifecycle runs via `ctx.effect(acquire -> disposer)` pairs with `await ctx.fiber.dispose()` in `finally` (never `ctx.start()/stop()` or `fiber.state` checks), both programmatic callers and `src/bin/cli.ts` invoke `cli.execute(new Input.Argv(argv))` so `CliSyntaxError` (`instanceof`) maps cleanly to exit code `2` instead of `executeArgv()`'s forced `process.exit(1)`, and options declare exclusively via `.option()` chains.

## Verdict 3 · Progressive-Disclosure Cold-Pool Skill & Dependency Boundary

Agent guidance ships as a single cold-pool skill package `~/.agents/packages/lion-report/` (zero resident tokens) organized by progressive disclosure: default `SKILL.md` covers **production artifact generation** only (`.md`/controlled `.mdx` + auto-synced 7-primitive cheat card + `check`/`build`/`catalog`/`assets`, zero design/CSS boilerplate) with a concise pointer to Playground (`lion-report dev`) and on-demand `./references/asset-authoring.md` for **constrained Web Dev asset design** (themes, components, templates). Dev-state asset authoring references lightweight spec sources (`@google/design.md`, `modern-web-guidance`, `astro`, `lion-design` Path B) by pointer only, while heavyweight design libraries (`impeccable`) stay out of repo dependencies (optional external 0-token `impeccable detect` only).

## Verdict 4 · Wayfinder -> `git-reactor` Seam & Deep-Module Granularity

Open planning stays in gitignored `.scratch/demo-v0/` (`wayfinder`) and crystallizes one-way into governed `docs/` nodes (`git-reactor 0.1.0`), gated by `REACTOR_AGENT=1 git-reactor check --cohesion` and `ack --all`. Governed nodes follow a deep-module split rule: split only along distinct phase lifecycles, future `lattice` source-anchor directories, or independent change blast radii, keeping each node self-contained (~45-120 lines) while keeping `~/agent-usage` reactor-free with prose-only cross-repo pointers.

## Rejected Alternatives & Rationale

- **Pure zero-framework script without Cordis**: rejected because it forfeits DSH kernel affinity and hot-reload plugin/Playground ergonomics, while Core-Shell 1A already keeps a zero-lock-in Vanilla escape hatch.
- **Unified IoC abstraction wrapper over Cordis and Vanilla**: rejected because abstracting away Fiber scopes either cripples Cordis or builds a redundant container.
- **React/Vue/Svelte/Tailwind/shadcn or heavyweight design dependencies**: rejected as overbuilt for a static single-file report compiler.
- **Separate top-level `lion-report-author` skill package**: rejected in favor of single-entry progressive disclosure (`SKILL.md` default production flow + on-demand `references/asset-authoring.md`), keeping the skill gateway concise while preserving zero Web-Dev noise during normal report builds.
- **Micro-card DAG fragmentation (15+ tiny 15-line stubs)**: rejected because metadata `ack:` churn outweighs prose value and fragments reading comprehension.
- **`/__playground` `<iframe>` wrapper shell (retired post-Demo v0)**: the outer Vanilla shell collided with the official `<astro-dev-toolbar>` (double toolbar), clipped `Cmd+P` print preview, and lost anchor URL navigation; the single-route `/` + `addDevToolbarApp` workbench keeps dev chrome physically out of `build()` without any of these costs.

## Consequences & Downstream Binding

- Binds `S-03` (`docs/specs/S-03-core-shell-cli-pipeline-playground.md`) for runtime/CLI/pipeline/Playground contracts and `I-01` (`docs/issues/I-01-lattice-anchor-rule.md`) for deferred `lattice` anchor cardinality rules.
- Changes to CLI, Cordis wiring, skills, or governance rules propagate strictly to `S-03` and `I-01`, leaving frozen `S-01` and `S-02` unaffected.
