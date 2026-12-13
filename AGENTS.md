# AGENTS.md · lion-report Workspace Manual

> Static single-file HTML report factory: compile plain Markdown into 100% self-contained, offline-openable report HTML. This repo is governed by `git-reactor 0.1.0` (progressive `.md` formalization DAG); unmarked `.md` files are ignored by the governor.

## Mission

`lion-report` turns everyday agent-session reports (Markdown) into deterministic, token-cheap, single-file static HTML: open L1-L4 primitives in, one portable `report.html` out. Themes, templates, and components are versioned assets, never regenerated per session, so style and structure stop drifting. The repo starts self-hosted but keeps community-neutral naming so it can open-source later without renames.

## Current Landed Baseline (Demo v0, `S-01..S-03` at `lattice`)

- Scope currently implemented in `src/`: L1-L4 only (Design Tokens, document AST, browser-native behavior primitives, 7-primitive catalog), rendered by Astro 7 (static single-file) over a pure Vanilla core, with Cordis 4 RC thin shell + `src/bin/vanilla.ts` escape hatch.
- Toolchain: Node 24 + pnpm + TypeScript (strict) + Vitest + Oxlint/Oxfmt.
- Dependency discipline: no heavyweight design libraries in repo deps (`impeccable` stays out; it may run only as an optional external 0-token `impeccable detect` acceptance command).
- `S-01`, `S-02`, and `S-03` stay aligned with the current disk codebase until M2 migration lands (`R-02` probe and `D-05` graduation to `stone` are complete).

## Ratified OSS `0.1` Target & Roadmap (`D-05` at `stone`, `R-02`, `I-02`, `docs/ROADMAP.md`)

- Core architecture: Astro leaves the core; core stays **100% pure JS with zero native binaries** over `unified` (unified across Report and future HTML Slides) + locked `liquidjs` + `ajv` (JSON Schema Draft 2020-12) + pure-JS PostCSS + `parse5` Guard + mandatory `<meta>` CSP + Node 24 native Dev Server with Shadow DOM workbench.
- Core built-in display (Option A, lazy-loaded, configurable off via `features.*`): `shiki/core` + JS regex engine + 25 curated `@shikijs/langs-precompiled` languages; `katex` defaulting to `output: "htmlAndMathml"` with on-demand 20-`woff2` base64 inlining (or `"mathml"` / `false`).
- Two-species external extensions: (1) **shareable pure-data assets** (`manifest` `schemaVersion: "0.1"`, fixed-filename allowlists, zero build-time code, 5 built-in L1 behaviors, shadcn-style `add`/`update`/`remove`/`eject` + Git-committed 3-state modding + `lock.json`), and (2) **Cordis capability plugins** (explicit project config + `package.json` exact pin, 5 standard-format slots, unconditionally Guard+CSP gated; Demo `0.1` ships optional `@lion-report/plugin-vega` and `@lion-report/plugin-graphviz`).
- Hermetic config & i18n: implicit `root: true` on `.lion-report/config.json`, BCP-47 everywhere (default `"en"`), unified zero-dep `locales/<bcp47>.json` (`en` + `zh` in `0.1`), and in-repo npm-shipped `skills/lion-report/` + pure-stdout `lion-report agent-guide`.
- Dev-state skills: lightweight spec sources only — [`GoogleChrome/modern-web-guidance-src`](https://github.com/GoogleChrome/modern-web-guidance-src) (binding for both repo dev and user `dev` mode) and `@google/design.md` CLI.
- Release split & Roadmap: Report ships first as Demo `0.1` inside a clean pnpm workspace alongside optional `@lion-report/plugin-{vega,graphviz}`; the `lion-slide` prototype (`D-04`) stays isolated on branch `feat/slides` (zero heavy Slides deps on the `v0.1` branch) and migrates into `packages/slides` as an experimental `v0.2` plugin alongside L2 runtime-JS research (`R-03`). L5 Agent Generative UI stays post-`v1.0` evaluation; `AG-UI` is explicitly unsupported. See `docs/ROADMAP.md` and `docs/issues/I-02-oss-v01-implementation-plan.md`.

## Wayfinder -> git-reactor Crystallization Seam

Planning lives in the gitignored `.scratch/` (`.scratch/demo-v0/` archived; `.scratch/oss-v0.1/` active design map & tickets 05-09); contracts live in the governed `docs/` graph (premises -> research -> decisions -> specs -> issues). The seam is one-way: every resolved `.scratch/` ticket must be crystallized into the matching `docs/` node, then gated by `REACTOR_AGENT=1 git-reactor check --cohesion` and `ack --all` before the next ticket is claimed. Governed `depends_on` edges must never point into `.scratch/` or into another repository; `.scratch/` files may link into `docs/` freely.

<!-- git-reactor:begin -->
## git-reactor Workspace Governance

This repository governs `.md` specs whose YAML frontmatter sets `reactor: true` (unmarked `.md` files are ignored).
- Skill reference: `skills/agent-reactor/SKILL.md`.
- Binary resolution: `git-reactor` on `PATH`, else `./target/release/git-reactor` or `./target/debug/git-reactor`.
- Always set `REACTOR_AGENT=1` for compact TOON output.
- Discover graph & holes: `status`, `query --holes`, `inspect <id|path>`.
- Opt in `.md` files with `adopt <paths...>`; update digests with `ack --all`.
- Before finishing any turn that edits governed `.md` or anchored files, run `REACTOR_AGENT=1 git-reactor check --cohesion` (even without `git commit`).
- Never emit `Reactor-Override:` trailers when `REACTOR_AGENT=1`.
<!-- git-reactor:end -->
