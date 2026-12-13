---
reactor: true
id: D-03
kind: decision
phase: stone
depends_on: [P-01, R-01]
ack:
  P-01: f4ecc298a501940c
  R-01: 32a6de5baf21b529
---
# D-03 · Pillar 3: Core-Shell 1A Runtime, Toolchain, Skills & Governance Seam

> Crystallizes Pillar 3 architecture verdicts (Wayfinder Ticket 04, amended by `D-05` pure-JS Vanilla pipeline, native Node 24 Dev Server, 5 plugin slots, Guard/CSP, shadcn-style distribution, and in-repo skill contracts) on top of `P-01` and `R-01`.

## Context & Pillar Scope

The report factory needs clean plugin, asset-distribution, and Dev Workbench extensibility without native binary install failures, arbitrary shared-asset code execution, or IoC lock-in. At the same time, its contract graph must split cleanly along real change axes without degenerating into either one monolithic spec or dozens of tiny stubs. This pillar locks down runtime layering, pure-JS compilation, CLI/plugin slots, skill distribution, and workspace governance.

## Verdict 1 · Core-Shell 1A Pure-JS Pipeline, Guard/CSP & Native Dev Isolation

The repository adopts Core-Shell 1A over a 100% pure-JS Vanilla core (zero native binaries; Astro 7 Demo v0 renderer retires in `I-02` M2):

- `src/core/` stays 100% pure Vanilla TypeScript (never importing `cordis`) owning the 6-layer pipeline (`unified`, locked `liquidjs` sandbox, `ajv` Draft 2020-12, pure-JS PostCSS scoping/scanning, `parse5` Single-File Guard, mandatory `<meta>` CSP), 5 pre-bundled L1 behaviors, lazy 25-lang Shiki & 20-`woff2` KaTeX, and staged atomic `add`/`update`/`remove`/`eject` distribution.
- `src/cordis/` acts as a thin Fiber adapter hosting CLI commands and 5 explicit project-configured plugin slots (`codeBlock`, static `math`/syntax, `assetPack`/`staticComponent`, `styleOptimizer`/`mediaOptimizer`, CLI `command`), while `src/bin/vanilla.ts` preserves a zero-Cordis escape hatch.
- `dev` runs on Node 24 native `node:http` + `fs.watch` + SSE reload serving the isomorphic report on `/` (zero `<iframe>`) with a dev-only injected Shadow DOM Workbench custom element (physically absent from `build()`) and Schema-generated Master Guide live sync.

## Verdict 2 · Toolchain, pnpm Workspace & Cordis 4 RC Lifecycle Discipline

The engineering base is locked to Node 24 + `pnpm` workspace + TypeScript (strict) + `Vitest` + `Oxlint/Oxfmt`, with exact Cordis 4 RC version pinning (no `^` range). All `src/cordis/` orchestration obeys `R-01` empirical constraints: lifecycle runs via `ctx.effect(acquire -> disposer)` pairs with `await ctx.fiber.dispose()` in `finally` (never `ctx.start()/stop()` or `fiber.state` checks), callers invoke `cli.execute(new Input.Argv(argv))` so `CliSyntaxError` (`instanceof`) maps to exit code `2`, and options declare exclusively via `.option()` chains.

## Verdict 3 · In-Repo Progressive-Disclosure Skill & `agent-guide` CLI

Agent guidance ships inside this repository and npm package under `skills/lion-report/` (`SKILL.md` for default `.md`/controlled `.mdx` production + `references/asset-authoring.md` for declarative theme/component/template authoring), paired with pure-stdout `lion-report agent-guide [--section prod|authoring|all] [--format md|agents-snippet]` and zero writes to `$HOME/.agents/`. Both repository development and user `dev` mode bind lightweight spec references (`GoogleChrome/modern-web-guidance-src` and `@google/design.md` CLI), keeping heavyweight design libraries (`impeccable`) out of repo dependencies.

## Verdict 4 · Wayfinder -> `git-reactor` Seam & CI Cohesion Gate

Open planning stays in gitignored `.scratch/` (`.scratch/demo-v0/` archived; `.scratch/oss-v0.1/` active) and crystallizes one-way into governed `docs/` nodes (`git-reactor 0.1.0`), gated by `REACTOR_AGENT=1 git-reactor check --cohesion` and `ack --all`, with GitHub Actions CI running the cohesion check so external contributors need no local `git-reactor` binary. Governed nodes follow a deep-module split rule (~45-120 lines, strictly within `max_doc_lines = 160`), splitting only along distinct phase lifecycles, `lattice` anchor directories, or independent change blast radii.

## Rejected Alternatives & Rationale

- **Pure zero-framework script without Cordis**: rejected because it forfeits DSH kernel affinity and hot-reload plugin/Playground ergonomics, while Core-Shell 1A already keeps a zero-lock-in Vanilla escape hatch.
- **Unified IoC abstraction wrapper over Cordis and Vanilla**: rejected because abstracting away Fiber scopes either cripples Cordis or builds a redundant container.
- **React/Vue/Svelte/Tailwind/shadcn or heavyweight design dependencies**: rejected as overbuilt for a static single-file report compiler.
- **Separate top-level `lion-report-author` skill package**: rejected in favor of single-entry progressive disclosure (`SKILL.md` default production flow + on-demand `references/asset-authoring.md`), keeping the skill gateway concise while preserving zero Web-Dev noise during normal report builds.
- **Micro-card DAG fragmentation (15+ tiny 15-line stubs)**: rejected because metadata `ack:` churn outweighs prose value and fragments reading comprehension.
- **`/__playground` `<iframe>` wrapper shell (retired post-Demo v0)**: the outer Vanilla shell collided with the official `<astro-dev-toolbar>` (double toolbar), clipped `Cmd+P` print preview, and lost anchor URL navigation; the single-route `/` + `addDevToolbarApp` workbench keeps dev chrome physically out of `build()` without any of these costs.

## Consequences & Downstream Binding

- Binds `S-03` (`docs/specs/S-03-core-shell-cli-pipeline-playground.md`) for runtime/CLI/pipeline/Guard/Workbench/distribution contracts and `I-01` (`docs/issues/I-01-lattice-anchor-rule.md`) for `lattice` anchor cardinality rules; `S-03` retains its landed Demo v0 `lattice` anchors until `I-02` M2 code migration lands and re-anchors it.
