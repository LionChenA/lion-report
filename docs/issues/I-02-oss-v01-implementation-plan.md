---
reactor: true
kind: issue
subkind: plan
phase: exploring
state: open
---
# I-02 · OSS Demo `0.1` Migration & Post-Demo Implementation Plan

> Governed execution plan tracking the transition from the landed Demo v0 baseline (`S-01..S-03` at `lattice`) to the open-source Demo `0.1` release (`D-05`), while keeping the `lion-slide` prototype (`D-04`) isolated on branch `feat/slides` until `v0.2`. Narrative rationale, rejected alternatives, full feature backlog, and risk/rollback analysis live in the unmarked [docs/ROADMAP.md](../ROADMAP.md).
> Upstream basis: [basis:: [[D-04-slides-compression-and-plugin-layering#^d04f10]]] · [basis:: [[D-05-oss-asset-model-trust-and-hermetic-project#^d05f10]]]

## Scope & Sequencing Rules

- `M0`–`M3` are complete for `v0.1.0` and `S-01`, `S-02`, and `S-03` are anchored at `lattice` over the landed Vanilla + Cordis 4 + Vite 8 + Lightning CSS + asset distribution + dual visualization plugin codebase.
- Report ships first as the sole published Demo `0.1` core npm package alongside optional workspace plugins (`packages/plugin-vega`, `packages/plugin-graphviz`); `lion-slide` (`D-04`) stays preserved on `feat/slides` with zero heavy Slides deps in `v0.1` lockfiles/CI and migrates into `packages/slides` (`@lion-report/plugin-slides`) in `v0.2`.
- Every milestone below is verified end-to-end before advancing, gated by `REACTOR_AGENT=1 reactor check --close` and Paired Anchor Diff audit + `reactor sync` whenever governed specs or anchored slices change.

## Milestones

### M0 · Consolidated `R-02` Probe & Contract Graduation (Zero `src/` Edits)

- [x] Run isolated `/tmp` probe covering 7 empirical checks (2x2 Vanilla/`liquidjs`/`ajv`/PostCSS/`parse5` parity, `@shikijs/langs-precompiled` TS cold start, KaTeX 20-`woff2` vs `mathml`, `file://` `<meta>` CSP & `file:`/`vscode:` link behavior, Node 24 native `http`/`fs.watch`/SSE dev server, clean install size/cold start vs `R-01`, and headless Node/WASM CJK label clipping for Vega-Lite and Graphviz).
- [x] Crystallize results into `docs/research/R-02-vanilla-pipeline-probe.md`, close `D-05` hole `T-07`, graduate `D-05` to `stone`, and amend `P-01`, `D-02`, and `D-03` cleanly.

### M1 · Clean Workspace Foundation, Open-Source Docs & Cross-Platform CI

- [x] Adopt a clean pnpm workspace (`pnpm-workspace.yaml` with root Report package + `packages/*` reserved for M3 optional chart plugins, zero Slides heavy dependencies on the `v0.1` branch while `feat/slides` holds the `v0.2` Slides prototype).
- [x] Add root `README.md`, `LICENSE`, `CONTRIBUTING.md`, exact Cordis/linter version pinning, compiled `dist/` ESM CLI build + tarball `node_modules` smoke check, `fixtures/` verification corpus, and cross-platform GitHub Actions CI (`ubuntu`, `macos`, `windows`: tests, double-build byte-determinism SHA-256 check, Guard E2E, and CI reactor closure check).

### M2 · Vanilla Core Compiler, Vite 8 + Lightning CSS Toolchain, Isomorphic Assets & Hermetic Config

- [x] Retire Astro 7 and PostCSS; ship the 6-layer Vanilla single-file compiler (`unified` + `remark-math` MDAST, 4-point locked `liquidjs`, `ajv` Draft 2020-12, `lightningcss` recursive `<lr-*>` scoping & minification, `parse5` + `lightningcss` Single-File Guard incl. inline `<svg>` & `url(#...)` scan, mandatory `<meta>` CSP), lazy Option A Shiki (25 precompiled langs) and KaTeX (on-demand 20 `woff2`), 5 `vite.build`-bundled L1 behaviors, Vite 8 (`lion-report/vite`) HMR Dev Server (`< 5 ms` zero-reload `lr:css-update`, `ssrLoadModule` TS plugin reload, Shadow DOM `<lr-dev-workbench>`), and the 5-unit `USS/PSS` CI physical storage ledger (`scripts/verify-hygiene.ts`: `lion-report:kernel` `22.41 MiB PSS <= 25 MiB` with `0` native binaries, isolating allowlisted N-API `.node` bindings strictly inside `lion-report:vite-toolchain`, while `R-02` documents single-run empirical latency baselines without brittle parallel-CI wall-clock thresholds).
- [x] Rewrite all 7 built-in components and 2 built-in templates to 100% isomorphic pure-data `manifest 0.1` assets (`starter.mdx`, `requires.components`, Light DOM `<lr-*>`), implement implicit `root: true` 3-tier `ReportConfig` / 4-tier `AssetResolver` / `engines` exit `2` / BCP-47 `locales/{en,zh}.json`, expose `"Everything is a Plugin"` `CordisPluginHost` (`ctx.use()` + `ReportService.batch()`), re-anchor `S-01..S-03` at `lattice`, and bring 100% of all 20 Vitest suites (`fixtures/` positive + 7 `security-negative/*` gates) green.

### M3 · Distribution, Dual Visualization Plugins & Demo `0.1` Release

- [x] Implement `registry.json` (`0.1`, atomic `items[]`) + staged atomic `add` (4 address forms, transitive `requires.components` & `defaultTheme`, full static review gate, atomic rejection), `update` (`customized` protection), `remove`, `assets eject`, timestamp-free `lock.json`, and zero-server `registries` seam.
- [x] Ship `@lion-report/plugin-vega` and `@lion-report/plugin-graphviz`, static in-repo `skills/lion-report/` (referencing `GoogleChrome/modern-web-guidance-src`), self-hosted Showcase HTML gallery, and clean `npx` release acceptance (`v0.1.0`).

### Post-Demo (`v0.2+`, Tracked for Follow-Up Specs)

- [ ] `v0.2`: Amend `P-01` and write `S-04` for experimental `@lion-report/plugin-slides` (unified MDAST `---` + ISA407 benchmark), run L2 runtime-JS research (`R-03`, `acorn` AST capability gate, `manifest 0.2`), evaluate multi-asset `registry.json#bundles[]`, upstream drift probes & static community index (`assets search`), and release optional `@lion-report/plugin-{shiki-full,echarts}`.
- [ ] `v0.3+`: Evaluate standalone `layout` asset extraction, optional image/PDF/Mermaid/Style-Dictionary plugins, community `locales/<bcp47>.json` PR packs, community framework SSR adapter contract tests, and `v1.0` contract freeze.
