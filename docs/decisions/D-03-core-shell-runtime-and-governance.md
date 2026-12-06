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

## Verdict 1 · Core-Shell 1A Architecture & Dual Surface Isolation

The repository adopts Core-Shell 1A with Astro 7 as the single static renderer:

- `src/core/` stays 100% pure Vanilla TypeScript owning gate, catalog, token, config, asset resolution, build wiring, and single-file guard logic; it must never `import 'cordis'`.
- `src/cordis/` acts solely as a thin Fiber adapter hosting CLI commands and plugin asset registration, while `src/bin/vanilla.ts` preserves a real zero-Cordis escape hatch accepting plain data.
- Production `build` and `dev` Playground isolate the pure isomorphic report surface (`/`) from the thin Vanilla control shell (`/__playground`), ensuring zero control chrome leaks into built artifacts.

## Verdict 2 · Toolchain & Cordis 4 RC Lifecycle Discipline

The engineering base is locked to Node 24 + `pnpm` + TypeScript (strict) + `Vitest` + `Biome/Oxlint`. All `src/cordis/` orchestration obeys `R-01` empirical constraints: lifecycle runs via `ctx.effect(acquire -> disposer)` pairs with `await ctx.fiber.dispose()` in `finally` (never `ctx.start()/stop()` or `fiber.state` checks), programmatic execution uses `cli.execute(new Input.Argv(argv))` while real CLI entrypoints wrap `executeArgv()`, `CliSyntaxError` is checked with `instanceof`, and options are declared via `.option()` chains.

## Verdict 3 · Usage/Dev Skills & Dependency Boundary

Usage-state agent sessions load only the thin cold-pool skill `~/.agents/packages/lion-report/SKILL.md` (zero design skills in active context). Dev-state relies solely on lightweight spec CLIs (`@google/design.md` and `modern-web-guidance`) with zero heavyweight design libraries such as `impeccable` in repository dependencies; external 0-token `impeccable detect` remains an optional out-of-tree acceptance command.

## Verdict 4 · Wayfinder -> `git-reactor` Seam & Deep-Module Granularity

Open planning stays in gitignored `.scratch/demo-v0/` (`wayfinder`) and crystallizes one-way into governed `docs/` nodes (`git-reactor 0.1.0`), gated by `REACTOR_AGENT=1 git-reactor check --cohesion` and `ack --all`. Governed nodes follow a deep-module split rule: split only along distinct phase lifecycles, future `lattice` source-anchor directories, or independent change blast radii, keeping each node self-contained (~45-120 lines) while keeping `~/agent-usage` reactor-free with prose-only cross-repo pointers.

## Rejected Alternatives & Rationale

- **Pure zero-framework script without Cordis**: rejected because it forfeits DSH kernel affinity and hot-reload plugin/Playground ergonomics, while Core-Shell 1A already keeps a zero-lock-in Vanilla escape hatch.
- **Unified IoC abstraction wrapper over Cordis and Vanilla**: rejected because abstracting away Fiber scopes either cripples Cordis or builds a redundant container.
- **React/Vue/Svelte/Tailwind/shadcn or heavyweight design dependencies**: rejected as overbuilt for a static single-file report compiler.
- **Micro-card DAG fragmentation (15+ tiny 15-line stubs)**: rejected because metadata `ack:` churn outweighs prose value and fragments reading comprehension.

## Consequences & Downstream Binding

- Binds `S-03` (`docs/specs/S-03-core-shell-cli-pipeline-playground.md`) for runtime/CLI/pipeline/Playground contracts and `I-01` (`docs/issues/I-01-lattice-anchor-rule.md`) for deferred `lattice` anchor cardinality rules.
- Changes to CLI, Cordis wiring, skills, or governance rules propagate strictly to `S-03` and `I-01`, leaving frozen `S-01` and `S-02` unaffected.
