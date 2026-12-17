# AGENTS.md · lion-report Workspace Manual

> Static single-file HTML report factory: compile plain Markdown and controlled MDX into 100% self-contained, offline-openable report HTML. This repo is governed by `reactor-ts` (`0.1.0` progressive `.md` state-machine linter & `.reactor/ledger.toml` dual-hash ledger); unmarked `.md` files are ignored by the governor.

## Mission

`lion-report` turns everyday agent-session reports (Markdown/MDX) into deterministic, token-cheap, single-file static HTML: open L1-L4 primitives in, one portable `report.html` out. Themes, templates, and components are versioned pure-data assets, never regenerated per session, so style and structure stop drifting. The repo keeps community-neutral naming across CSS variables, `<lr-*>` tags, and asset protocols.

## Current Landed Baseline (`M0`–`M2` Complete, `S-01..S-03` Re-Anchored at `lattice`)

- **Core compiler (`src/core/`, 100% pure Vanilla TypeScript, zero `cordis` imports)**: direct `unified` + `remark-gfm` (+ `remark-math`) MDAST pipeline (`.md` pure CommonMark/GFM; `.mdx` `+ remark-mdx` Safe MDX AST gate) -> 4-point locked `liquidjs` sandbox -> `ajv` Draft 2020-12 `schema.json` validation -> `lightningcss` (`1.33.0`, CSS Nesting lowering, recursive `:is/:where/:not/:has/:nth-child` selector guard, `<lr-*>` Light DOM auto-scoping, deterministic minification) -> `parse5` + `lightningcss` `guardSingleFile()` + mandatory `<meta>` CSP (`connect-src 'none'`).
- **Built-in assets & display (`assets/`, `locales/`)**: 11 isomorphic pure-data `manifest 0.1` assets (`2` themes, `2` templates, `7` Light DOM `<lr-*>` components), 5 `vite.build`-bundled L1 behavior IIFEs (`theme-toggle`, `lang-toggle`, `copy-code`, `tabs`, `sort-table`), lazy 25-language precompiled pure-JS Shiki, lazy on-demand 20-`woff2` KaTeX (`htmlAndMathml` / `mathml` / `false`), implicit `root: true` 3-tier `ReportConfig`, 4-tier `AssetResolver`, and BCP-47 `locales/{en,zh}.json`.
- **Cordis 4 plugin host & Vite 8 toolchain (`src/cordis/`, `src/vite/`, `src/bin/`)**: `"Everything is a Plugin"` `CordisPluginHost` (`ctx.use()` + `ReportService.batch()` transactional Fiber lifecycle), `src/bin/vanilla.ts` zero-Cordis escape hatch, and `lion-report/vite` (`vite@8.4.1`, `< 5 ms` zero-reload `lr:css-update` HMR, `server.ssrLoadModule` local `.ts` plugin hot-reload, Shadow DOM `<lr-dev-workbench>` physically excluded from `buildReport()`).
- **Toolchain & storage hygiene**: Node 24 + pnpm workspace + TypeScript (strict) + Vitest + Oxlint/Oxfmt; `scripts/verify-hygiene.ts` enforces per-plugin `USS/PSS` + 4 KiB physical block conservation (`lion-report:kernel` `22.41 MiB PSS` / `0` `.node`, restricting allowlisted N-API `.node` bindings strictly to `lion-report:vite-toolchain`). No heavyweight design libraries in repo deps (`impeccable` stays out).

## Active `M3` Scope & Post-Demo Roadmap (`D-05`, `R-02`, `I-02`, `docs/ROADMAP.md`)

- **Two-species external extensions**: (1) **shareable pure-data assets** (`manifest` `schemaVersion: "0.1"`, fixed-filename allowlists, zero build-time code, `M3` shadcn-style `add`/`update`/`remove`/`eject` + Git-committed 3-state modding + timestamp-free `lock.json`), and (2) **Cordis capability plugins** (explicit `config.plugins[]` + `package.json` pin across 5 standard-format slots, unconditionally Guard+CSP gated; `M3` ships optional `@lion-report/plugin-vega` and `@lion-report/plugin-graphviz` under `packages/*`).
- **In-repo skills (`M3`)**: static usage-state guidance ships inside `skills/lion-report/` directing agents to `lion-report catalog --prompt` (zero writes to `$HOME/.agents/`, zero codegen meta-pipelines); dev-state knowledge sources bind lightweight spec references only ([`GoogleChrome/modern-web-guidance-src`](https://github.com/GoogleChrome/modern-web-guidance-src) and `@google/design.md` CLI).
- **Release split & Roadmap**: Report ships first as Demo `0.1` alongside optional `@lion-report/plugin-{vega,graphviz}`; the `lion-slide` prototype (`D-04`) stays isolated on branch `feat/slides` (zero heavy Slides deps on the `v0.1` branch) and migrates into `packages/slides` as an experimental `v0.2` plugin alongside L2 runtime-JS research (`R-03`). L5 Agent Generative UI stays post-`v1.0` evaluation; `AG-UI` is explicitly unsupported. See `docs/ROADMAP.md` and `docs/issues/I-02-oss-v01-implementation-plan.md`.

## Wayfinder -> reactor-ts Crystallization Seam

Planning lives in the gitignored `.scratch/` (`.scratch/demo-v0/` archived; `.scratch/oss-v0.1/` active transient execution plans); contracts live in the governed `docs/` graph (premises -> research -> decisions -> specs -> issues). The seam is one-way: every resolved `.scratch/` ticket must be crystallized into the matching `docs/` node, then gated by `REACTOR_AGENT=1 reactor check --close` (and Reviewer Subagent audit + `reactor sync` for any `paired_diffs`) before the next ticket is claimed. Governed `[basis:: ...]` edges must never point into `.scratch/` or into another repository; `.scratch/` files may link into `docs/` freely.

<!-- reactor-ts:begin -->
## reactor-ts Workspace Governance

This repository governs `.md` documents whose YAML frontmatter sets strict boolean `reactor: true` (unmarked `.md` files are ignored) against the external `.reactor/ledger.toml` dual-hash ledger.
- Skill reference & mandatory 4-step closure protocol: `.reactor/SKILL.md`.
- Binary resolution: `reactor` on `PATH`.
- Always set `REACTOR_AGENT=1` for compact TOON v4.4 output.
- Discover graph & sync state: `REACTOR_AGENT=1 reactor status` and `REACTOR_AGENT=1 reactor inspect <uri|uri#^slug-id>`.
- In-flight edits: bare `reactor check` on `worktree` is non-blocking (`exit 0`) unless a `- [ ] -> - [x]` flip or `state -> done` transition auto-triggers closure.
- Closure gate: before finishing any turn that closes tasks, edits anchored slices, or prepares a commit, run `REACTOR_AGENT=1 reactor check --close` (or `--staged`).
- Paired Anchor Diff review: whenever `check --close` emits `paired_diffs`, audit every card through a fresh, context-isolated Reviewer Subagent before advancing `.reactor/ledger.toml` via `REACTOR_AGENT=1 reactor sync <target...|--reviewed>`, then re-run `REACTOR_AGENT=1 reactor check --close` (`exit 0`).
<!-- reactor-ts:end -->
