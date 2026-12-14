---
reactor: true
id: I-02
kind: issue
subkind: plan
phase: exploring
state: open
depends_on: [D-04, D-05]
ack:
  D-04: b5614cb5fc37e753
  D-05: fc46bc1b4ad6ac1c
---
# I-02 · OSS Demo `0.1` Migration & Post-Demo Implementation Plan

> Governed execution plan tracking the transition from the landed Demo v0 baseline (`S-01..S-03` at `lattice`) to the open-source Demo `0.1` release (`D-05`), while keeping the `lion-slide` prototype (`D-04`) isolated on branch `feat/slides` until `v0.2`. Narrative rationale, rejected alternatives, full feature backlog, and risk/rollback analysis live in the unmarked [docs/ROADMAP.md](../ROADMAP.md).

## Scope & Sequencing Rules

- `S-01`, `S-02`, and `S-03` remain aligned to the current Astro Demo v0 codebase until M2 code migration lands, preserving `lattice` truthfulness (`R-02` probe and M0 contract graduation are complete).
- Report ships first as the sole published Demo `0.1` core npm package alongside optional workspace plugins (`packages/plugin-vega`, `packages/plugin-graphviz`); `lion-slide` (`D-04`) stays preserved on `feat/slides` with zero heavy Slides deps in `v0.1` lockfiles/CI and migrates into `packages/slides` (`@lion-report/plugin-slides`) in `v0.2`.
- Every milestone below is verified end-to-end before advancing, gated by `REACTOR_AGENT=1 git-reactor check --cohesion` and `ack --all` whenever governed specs change.

## Milestones

### M0 · Consolidated `R-02` Probe & Contract Graduation (Zero `src/` Edits)

- [x] Run isolated `/tmp` probe covering 7 empirical checks (2x2 Vanilla/`liquidjs`/`ajv`/PostCSS/`parse5` parity, `@shikijs/langs-precompiled` TS cold start, KaTeX 20-`woff2` vs `mathml`, `file://` `<meta>` CSP & `file:`/`vscode:` link behavior, Node 24 native `http`/`fs.watch`/SSE dev server, clean install size/cold start vs `R-01`, and headless Node/WASM CJK label clipping for Vega-Lite and Graphviz).
- [x] Crystallize results into `docs/research/R-02-vanilla-pipeline-probe.md`, close `D-05` hole `T-07`, graduate `D-05` to `stone`, and amend `P-01`, `D-02`, and `D-03` with `ack --all` passing.

### M1 · Clean Workspace Foundation, Open-Source Docs & Cross-Platform CI

- [x] Adopt a clean pnpm workspace (`pnpm-workspace.yaml` with root Report package + `packages/*` reserved for M3 optional chart plugins, zero Slides heavy dependencies on the `v0.1` branch while `feat/slides` holds the `v0.2` Slides prototype).
- [x] Add root `README.md`, `LICENSE`, `CONTRIBUTING.md`, exact Cordis/linter version pinning, compiled `dist/` ESM CLI build + tarball `node_modules` smoke check, `fixtures/` verification corpus, and cross-platform GitHub Actions CI (`ubuntu`, `macos`, `windows`: tests, double-build byte-determinism SHA-256 check, Guard E2E, and CI `git-reactor check --cohesion`).

### M2 · Pure-JS Vanilla Core Rewrite, Isomorphic Assets & Hermetic Config

- [ ] Remove Astro from core and implement the 6-layer pure-JS pipeline (`unified` + `remark-math`, locked `liquidjs`, `ajv` Draft 2020-12, PostCSS security/scoping, `parse5` Guard incl. inline `<svg>` & `url(#...)` scan, mandatory `<meta>` CSP) plus lazy Option A Shiki (25 precompiled langs) and KaTeX (on-demand 20 `woff2`), 5 pre-bundled L1 behaviors, Node 24 native Dev Server with Shadow DOM workbench, and calibrated CI perf/footprint budget gates (`<= 25 MB`, `<= 250/400/600 ms`).
- [ ] Rewrite all 7 built-in components and 2 built-in templates to 100% isomorphic `manifest 0.1` assets (`starter.mdx`, `requires.components`, Light DOM `<lr-*>`), implement implicit `root: true` 3-tier config / 4-tier `AssetResolver` / `engines` exit `2` / BCP-47 / `locales/{en,zh}.json`, expose Cordis 5 standard-format plugin slots, and re-anchor `S-01..S-03` at `lattice`.

### M3 · Distribution, Dual Visualization Plugins & Demo `0.1` Release

- [ ] Implement `registry.json` (`0.1`) + staged atomic `add` (4 address forms, bundles, transitive `requires.components`, full static review gate, whole-bundle atomic rejection), `update` (`customized` protection), `remove`, `assets eject`, `check --verify-upstream`, timestamp-free `lock.json`, and zero-server `registries` seam.
- [ ] Ship `@lion-report/plugin-vega` and `@lion-report/plugin-graphviz`, in-repo `skills/lion-report/` (referencing `GoogleChrome/modern-web-guidance-src`) + pure-stdout `lion-report agent-guide`, self-hosted Showcase HTML gallery, and clean `npx` release acceptance (`v0.1.0`).

### Post-Demo (`v0.2+`, Tracked for Follow-Up Specs)

- [ ] `v0.2`: Amend `P-01` and write `S-04` for experimental `@lion-report/plugin-slides` (unified MDAST `---` + ISA407 benchmark), run L2 runtime-JS research (`R-03`, `acorn` AST capability gate, `manifest 0.2`), add static community index (`assets search`), and release optional `@lion-report/plugin-{shiki-full,echarts,lightningcss}`.
- [ ] `v0.3+`: Evaluate standalone `layout` asset extraction, optional image/PDF/Mermaid/Style-Dictionary plugins, community `locales/<bcp47>.json` PR packs, community framework SSR adapter contract tests, and `v1.0` contract freeze.
