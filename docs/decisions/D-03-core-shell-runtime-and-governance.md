---
reactor: true
kind: decision
phase: stone
---
# D-03 · Pillar 3: Core-Shell 1A Runtime, Vite 8 Toolchain, Skills & Governance Seam

> Crystallizes Pillar 3 architecture verdicts (Wayfinder Ticket 04, amended by `D-05` Vanilla single-file compiler, Vite 8 + Lightning CSS toolchain convergence, Cordis 4 plugin slots, Guard/CSP, shadcn-style distribution, and in-repo skill contracts). ^d03f10
> Upstream basis: [basis:: [[P-01-context-and-boundaries#^p01f10]]] · [basis:: [[R-01-node24-empirical-probe#^r01f10]]]

## Context & Pillar Scope

The report factory needs clean plugin, asset-distribution, and Dev Workbench extensibility without arbitrary shared-asset code execution, brittle hand-rolled dev bundlers, or IoC lock-in. At the same time, its contract graph must split cleanly along real change axes without degenerating into either one monolithic spec or dozens of tiny stubs. This pillar locks down runtime layering, Vite 8 + Lightning CSS dev/build infrastructure, CLI/plugin slots, skill distribution, and workspace governance.

## Verdict 1 · Core-Shell 1A Vanilla Compiler, Guard/CSP & Vite 8 Dev Isolation

The repository adopts Core-Shell 1A over a Vanilla single-file compiler paired with Vite 8 + Lightning CSS as first-class modern Web Dev Infra (retiring the Astro 7 Demo v0 renderer in `M2-C`):

- `src/core/` stays 100% pure Vanilla TypeScript (zero `cordis` imports) owning the 6-layer single-file compiler (`unified`, locked `liquidjs` sandbox, `ajv` Draft 2020-12, `lightningcss` recursive scoping/minification, `parse5` Single-File Guard, mandatory `<meta>` CSP with `connect-src 'none'`), 5 pre-bundled L1 behaviors, lazy 25-lang Shiki & 20-`woff2` KaTeX, and staged atomic `add`/`update`/`remove`/`eject` distribution.
- `src/cordis/` acts as an `"Everything is a Plugin"` Fiber host (`ctx.use()` + `report.batch()`) mounting built-in capabilities (`builtinAssets`, `builtinShiki`, `builtinKatex`, `cliCommands`) alongside 5 explicit project-configured plugin slots (`codeBlock`, static `math`/syntax, `assetPack`/`staticComponent`, `styleOptimizer`/`mediaOptimizer`, CLI `command`), while `src/bin/vanilla.ts` preserves a zero-Cordis escape hatch.
- `src/vite/` (`lion-report/vite`) integrates Vite 8 (`createServer`, Rolldown + Oxc, WebSocket HMR, `server.ssrLoadModule` TypeScript plugin hot-reload) to serve the isomorphic report on `/` with `< 5 ms` zero-reload `lr:css-update` theme swaps, a dev-only Shadow DOM `<lr-dev-workbench>` client (physically absent from `buildReport()`), and an on-demand Schema-generated Master Guide materialized in `os.tmpdir()` (zero project `.lion-report/` disk clutter).

## Verdict 2 · Toolchain, Package Exports & Cordis 4 RC Lifecycle Discipline

The engineering base is locked to Node 24 + `pnpm` workspace (repo/CI dev workflow only; published npm tarball ships precompiled `dist/{bin,core,cordis,vite}` + `assets/` + `locales/` exposing `"."`, `"./vite"`, `"./cordis"`, `"./package.json"`) + TypeScript (strict) + `Vitest` + `Oxlint/Oxfmt`, with in-memory `vite.build` (`minify: "oxc"`) pre-bundling the 5 L1 behavior IIFEs and exact Cordis 4 RC pinning.
All `src/cordis/` orchestration obeys `R-01` constraints: plugins mount via `ctx.use()` and `ctx.effect(acquire -> disposer)` pairs with `await ctx.fiber.dispose()` in `finally`.
CLI invocations use `cli.execute(new Input.Argv(argv))` mapping `CliSyntaxError` and Zod 4 `ValidationError` (`plugin-config-invalid`) to exit code `2`, and per-plugin physical storage (`USS/PSS` + 4 KiB blocks) is enforced by `scripts/verify-hygiene.ts`.

## Verdict 3 · In-Repo Progressive-Disclosure Skill

Agent guidance ships as static Markdown inside this repository and npm package under `skills/lion-report/` (`SKILL.md` for default `.md`/controlled `.mdx` production + `references/asset-authoring.md` for declarative theme/component/template authoring), directing agents to `lion-report catalog --prompt` for live active-catalog schemas with zero codegen meta-pipelines and zero writes to `$HOME/.agents/`. Both repository development and user `dev` mode bind lightweight spec references (`GoogleChrome/modern-web-guidance-src` and `@google/design.md` CLI), keeping heavyweight design libraries (`impeccable`) out of repo dependencies.

## Verdict 4 · Wayfinder -> `reactor-ts` Seam & CI Closure Gate

Open planning stays in gitignored `.scratch/` (`.scratch/demo-v0/` archived; `.scratch/oss-v0.1/` active) and crystallizes one-way into governed `docs/` nodes (`reactor-ts` `0.1.0`), gated by `REACTOR_AGENT=1 reactor check --close` and Paired Anchor Diff review + `reactor sync`, with GitHub Actions CI running the check when `reactor` is available so external contributors need no local binary.
Governed nodes follow a deep-module split rule (~45-120 lines, strictly within `max_doc_lines = 160`), splitting only along distinct phase lifecycles, `lattice` anchor directories, or independent change blast radii.

## Rejected Alternatives & Rationale

- **Hand-rolled `node:http` + `fs.watch` + SSE dev server & 3-package PostCSS stack**: superseded in `M2-C` by Vite 8 + Lightning CSS, eliminating custom watcher/HMR/TS-loader maintenance while giving users `lion-report/vite`, zero-reload CSS HMR, native CSS Nesting, and CSS minification without impacting offline single-file HTML output.
- **Pure zero-framework script without Cordis**: rejected because it forfeits DSH kernel affinity and transactional Fiber plugin hot-reload, while Core-Shell 1A already keeps a zero-lock-in Vanilla escape hatch.
- **Unified IoC abstraction wrapper over Cordis and Vanilla**: rejected because abstracting away Fiber scopes either cripples Cordis or builds a redundant container.

- **React/Vue/Svelte/Tailwind/shadcn or Astro 7 as core report runtime**: rejected as overbuilt (~80 MB Astro graph) for a static single-file report compiler.
- **Separate top-level `lion-report-author` skill package or micro-card DAG fragmentation**: rejected in favor of single-entry progressive disclosure and cohesive deep-module specs.
- **`/__playground` `<iframe>` wrapper shell**: retired in favor of single-route `/` + Shadow DOM `<lr-dev-workbench>` so `Cmd+P` print preview and `#anchor` navigation stay faithful while keeping dev chrome physically out of `buildReport()`.

## Consequences & Downstream Binding

- Binds `S-03` (`docs/specs/S-03-core-shell-cli-pipeline-playground.md`) for runtime/CLI/pipeline/Guard/Vite-Workbench/ledger contracts and `I-01` (`docs/issues/I-01-lattice-anchor-rule.md`) for historical `lattice` anchor governance context.
