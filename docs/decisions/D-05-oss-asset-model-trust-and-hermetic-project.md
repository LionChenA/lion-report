---
reactor: true
id: D-05
kind: decision
phase: stone
depends_on: [P-01, D-02, D-03, R-02]
ack:
  D-02: 5a2d23bfc9e7152c
  D-03: aeed6a1f126c4c9d
  P-01: f4ecc298a501940c
  R-02: 5871bc95b5778565
---
# D-05 · OSS Foundation: Asset Model, Trust, Runtime JS & Hermetic Project

> Crystallizes the open-source `0.1` foundation verdicts (Wayfinder Tickets 05–09 and the `R-02` empirical probe) on top of `P-01`, `D-02`, `D-03`, and `R-02` (`phase: stone`, zero open holes).

## Context

Demo v0 was designed for a single owner. Opening the project means strangers install the CLI, and strangers publish and install themes, components and templates. That shifts the risk from authoring content (already covered by the Safe MDX gate) to asset code, and shifts determinism from one machine to many.

## Verdict 1 · Three-Kind Declarative Asset Model, `manifest 0.1` & Zero Build-Time Code

- Assets stay strictly 3 shareable kinds forming an explicit composition DAG: **theme** (pure CSS visual layer: required `DESIGN.md`, optional `theme.css`), **component** (atomic building block: required `template.liquid`, `schema.json`, optional `style.css`), and **template** (need-driven composition: required `layout.liquid`, `style.css`, optional `print.css` and `starter.mdx`, declaring `requires.components` and optional `defaultTheme`; `layout.liquid` may invoke declared required components).
- When an asset is installed from outside the project, if it carries build-time code or any file outside its kind's fixed-filename allowlist (such as `.js`/`.ts` or stray subdirectories), the system shall reject it; build-time code is allowed only in built-in code and explicitly configured Cordis plugins, never in shared assets installed via `add`.
- Local directories store one atomic asset per directory, while multi-asset bundles grouping components, themes and templates live at the distribution layer (`registry.json`, Verdict 5).
- Public Demo manifest locks `.strict()` `schemaVersion: "0.1"` (superseding unpublished internal `S-02` v1): common required `id` (`@scope/kebab-name`), `kind`, `version`, `description`, `license`, `author`, `engines: { lionReport, tokenContract: "0.1" }` plus optional `derivedFrom?: { id, version, source? }`; component `tagName`, `componentKind`, `slots`, `tokens`, `behaviors?`, `override?`; template `defaultToc`, `requires?`, `defaultTheme?`, `behaviors?`.
- Components and templates render via a locked `liquidjs` subset (`strictVariables`, `strictFilters`, `ownPropertyOnly`, `outputEscape: "escape"`, `raw` and filesystem tags `include`/`render`/`layout` disabled, explicit pure-function filter allowlist, core-trusted `{% slot %}` and `{% region %}` tags), validate props uniformly through `ajv` (JSON Schema Draft 2020-12), and all 7 built-in components plus 2 built-in templates rewrite isomorphically to this format with zero privileged core path.

## Verdict 2 · L1 Behavior Library, Mandatory CSP, Guard & L2 Deferral

- Demo `0.1` ships exact 5 on-demand deduplicated L1 behaviors (`theme-toggle`, `lang-toggle`, `copy-code`, `tabs`, `sort-table`); native HTML/CSS (`<details>`, `popover`, `<dialog>`, `:has()`, `overflow-x: auto`) always takes priority, backed by `https://github.com/GoogleChrome/modern-web-guidance-src` in both repository development and user `dev` mode.
- In Demo `0.1`, `manifest.json` omits any `scripts` field; templates and components declare `data-lr-behavior="<name>"` (string `data-lr-*` options only) and list `<name>` in `behaviors[]`, while core inlines one deduplicated IIFE `<script data-lr-behavior-script="<name>">` per active behavior (zero `<script>` tags when unused) and rejects undeclared or unknown behaviors whole.
- Every built HTML unconditionally injects `<meta http-equiv="Content-Security-Policy">` (`default-src 'none'; connect-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; script-src <'none' | 'sha256-...'>; base-uri 'none'; form-action 'none'; object-src 'none';`); clickable `<a href>` navigation links permit `https:`, `http:`, `mailto:`, `file:`, relative paths, `#anchors`, and local desktop app protocols (such as `vscode:` and `obsidian:`) while forbidding `javascript:`, `vbscript:`, and `data:`, whereas embedded resources remain strictly `data:`-only.
- Single-File Guard runs over `parse5` + `postcss` + `postcss-value-parser` across HTML and inline `<svg>` subtrees (including `<svg>` `<style>` blocks and URL-bearing presentation attributes), enforcing closed L1 script allowlist with exact CSP SHA-256 match, zero `on*` handlers, zero `<foreignObject>`, zero CSS `@import`, `url(...)` restricted to `data:image/...`, on-demand KaTeX `data:font/woff2;base64,...`, and same-document `#fragment` references (`url(#...)` matching `/^#[A-Za-z_][A-Za-z0-9_.:-]*$/`), and mandatory CSP presence (`single-file-guard-failed`, exit `1`).
- Custom runtime scripts (L2: script declaration schema, static AST capability filtering, and browser CSP verification) are deferred to a dedicated research track for `0.2+`; when enabled later, undeclared capabilities shall reject the whole asset rather than strip or downgrade it.

## Verdict 3 · Vanilla Core Without Astro; Unified Pipeline & Web Standards Output

- The core renderer is Vanilla TypeScript over Node-ecosystem libraries; Astro leaves the core, and both Report and future HTML Slides unify on one `unified` / MDAST pipeline (splitting slides on `thematicBreak` `---`, without `markdown-it` or Marpit).
- Components mount inside Light DOM Custom Element hosts (`<lr-callout>`, `<lr-acme-card>`) with PostCSS (`postcss-selector-parser`) auto-scoping component `style.css` under its host tag and forbidding `html`, `body`, and `:root` selectors inside component CSS.
- Dev preview runs on Node 24 native `node:http` + `fs.watch` + SSE full-page reload with a dev-only injected Shadow DOM workbench custom element (physically absent from `build()`).
- Framework adapters (React, Vue, Svelte) are community-maintained Cordis plugins compiling into the same output contract; this project does not maintain them.
- Empirical parity, precompiled Shiki/KaTeX/CSP/CJK measurements, and final CI performance-budget calibration are verified in `R-02` (`docs/research/R-02-vanilla-pipeline-probe.md`: 7/7 checks PASS, 0 native binaries, umbrella `shiki` excluded to stay within `<= 25 MB`, live `file://` `<meta>` CSP confirmed in headless WebKit).

## Verdict 4 · Hermetic Project, First-Class Asset Customization & Extensible i18n

- Presence of `.lion-report/config.json` implicitly sets `"root": true` (opt-out only via explicit `"root": false`), stopping upward and global lookup; ad-hoc single-file builds without a project config also use built-in defaults only for build-affecting keys, confining `~/.config/lion-report/config.json` strictly to non-output CLI preferences (`dev.open`, `dev.port`, `uiLang`) and `init` seed defaults.
- Build-affecting `ReportConfig` collapses to 3 tiers (`CLI > Frontmatter > project .lion-report/config.json > built-in defaults`), and `AssetResolver` collapses to 4 tiers (`CLI path > project .lion-report/ > project-enabled Cordis plugins > built-in assets/`); unsatisfied `engines.lionReport` or `tokenContract` fails with exit `2` (`engine-version-mismatch`, overridable only via `--ignore-engines`).
- Project-vendored assets under `.lion-report/` are committed to project Git (enabling branch-based local customization with guaranteed byte reproducibility), while timestamp-free `.lion-report/lock.json` (`schemaVersion: "0.1"`) records upstream provenance (`kind`, `version`, `source`, `resolvedRef` 40-char SHA or `"local"`, sorted `files` SHA-256) and derives three states automatically: `synced`, `customized` (normal `check`/`build` pass cleanly while running full security gates on disk bytes; `<meta>` appends `+local`; `update` refuses silent overwrite), and `local`/`ejected` (`lion-report assets eject <id>` with optional `derivedFrom`); CI strictness opts into `check --verify-upstream`.
- Builds enforce byte-for-byte determinism (zero wall-clock timestamps, zero `TZ`/`LANG`/`LC_*` sensitivity, UTC LiquidJS `date`, zero host absolute paths, UTF-8 sorted traversal, POSIX `/`, CI double-build SHA-256 check) and emit deterministic `<meta name="generator">` and `<meta name="lion-report-assets">` provenance tags.
- All `zh | en` enums migrate to canonical BCP-47 tags (`Intl.getCanonicalLocales()`, open-source built-in default `"en"`, `--alt` requiring two distinct canonical tags); a single flat JSON dictionary seam (`locales/<bcp47>.json`, shipping `en` and `zh` in Demo `0.1`, extensible via community PRs) drives report HTML chrome/L1 labels strictly from each pane's document `lang` (exact -> primary subtag -> `"en"`) while dev workbench and CLI text follow non-output `uiLang` (`--json` codes stay invariant English).

## Verdict 5 · Shadcn-Style Distribution, Atomic Review Gate, `registries` Seam & In-Repo Skill

- Community GitHub asset repositories place a `.strict()` `registry.json` (`schemaVersion: "0.1"`) at root declaring `namespace`, `items[]`, and optional multi-asset `bundles[]`; `lion-report add <target> [--dry-run] [--diff] [--force] [--json]` accepts four address forms (`owner/repo/item[#ref]`, mapped `@namespace/item[#ref]`, direct `https://` URL, and local path) over Node native `fetch` (zero `git` binary required, supporting `GITHUB_TOKEN`).
- `add` runs as a staged atomic transaction in `os.tmpdir()` expanding bundles and transitive `template` `requires.components`, running every static review gate (`manifest 0.1` + `engines`, fixed-filename allowlist forbidding `.js`/`.ts`, `DESIGN.md` / `schema.json`, locked `liquidjs` parse, L1 `behaviors[]`, PostCSS CSS guard), and rejecting the whole item/bundle atomically with zero writes on any violation (exit `1` security/contract failure, `2` usage/missing/conflict/engine mismatch, `3` network/I/O).
- Lifecycle completes with `update [id] [--diff] [--force]` (`synced` advances `resolvedRef`, `customized` refuses silent overwrite exit `1`), `remove <id> [--force]` (blocks exit `2` if required by an installed template), and `assets eject <id>`; reusable cross-project customizations live on user-forked asset repo branches fetched via `add owner/repo/item#custom-branch` with zero nested `.git` directories.
- Project `.lion-report/config.json` reserves an optional zero-server `registries` namespace-to-URL map (supporting `{name}` and `${ENV_VAR}` header expansion strictly during `add`/`update`, never during offline `check`/`build`; `@lion-report` resolves locally to built-in `assets/`).
- Agent skills ship inside this repository and npm package (`skills/lion-report/SKILL.md` + `references/asset-authoring.md` referencing `https://github.com/GoogleChrome/modern-web-guidance-src`) paired with pure-stdout `lion-report agent-guide [--section prod|authoring|all] [--format md|agents-snippet]`, retiring all writes to `$HOME/.agents/`.

## Verdict 6 · Lean Pure-JS Core, Display Admission Gate & Two-Species Extensions

- Stack selection follows "lean core, open edges; format compatibility over implementation compatibility": core stays 100% pure JavaScript with zero native binaries, and third-party library types never leak into public contracts.
- Core CSS uses pure-JS PostCSS (`postcss` + `postcss-value-parser` + `postcss-selector-parser`) for Guard URL/`@import` scanning, selector scoping and deterministic merging; `lightningcss` stays out of core as an optional optimizer plugin.
- High-frequency, deterministic AI-era display features enter core enabled by default only when all four gates hold: (1) broad report need, (2) 100% deterministic pure JS with zero browser or native-binary dependency, (3) document-level lazy loading and on-demand output injection (0 ms / 0 B when unused), and (4) explicit project config toggle to disable and strip (`features.*`):
  - **Code highlighting (Option A)**: `shiki/core` + pure-JS regex engine + 25 curated `@shikijs/langs-precompiled` languages and 2 light/dark themes (~1–1.5 MB core delta); unlisted languages fall back to plain `<pre><code>` with a non-blocking hint to optional `@lion-report/plugin-shiki-full`.
  - **LaTeX math (Option A)**: `katex` defaulting to `output: "htmlAndMathml"` with on-demand full 20-`woff2` base64 font inlining (~338 KB base64) only when math nodes exist, plus config options for zero-font `"mathml"` or `false` disable.
- External extensions split cleanly into two species: **shareable assets** (pure data, `add` + lock) and **capability plugins** (Cordis plugins explicitly listed in project `config.json` and pinned via `package.json`, never global auto-discovery); Cordis 4 RC remains the public plugin/CLI surface with exact version pinning (no `^` range) while `src/bin/vanilla.ts` preserves a zero-Cordis escape hatch.
- Plugins attach only through 5 standard-format slots (`codeBlock`, static `math`/syntax, `assetPack`/`staticComponent`, `styleOptimizer`/`mediaOptimizer`, CLI `command`), and all plugin output passes Single-File Guard and CSP unconditionally.
- Demo `0.1` ships two lightweight first-party optional visualization plugins over `codeBlock` (zero chart deps in core): `@lion-report/plugin-vega` (`vega-lite` + `vega`, ~9.23 MB, `DESIGN.md` theme mapping, official `v6.json` Schema + column-existence check) for statistical/data charts, and `@lion-report/plugin-graphviz` (`@viz-js/viz`, ~4.77 MB zero-dep WASM, `DESIGN.md` attribute defaults via `dot2svg`) for DAG/architecture/FSM diagrams; `@lion-report/plugin-echarts` (~60.3 MB, SSR ARIA crash `echarts#19191`, JS callback friction) stays deferred as a second-tier BI plugin / Slides-shared option.
- Release and packaging boundary: Report ships first as the sole published Demo `0.1` core package inside a clean pnpm workspace alongside optional `@lion-report/plugin-{vega,graphviz}`; the `lion-slide` prototype (`D-04`) stays isolated on branch `feat/slides` until `v0.2` migrates it into `packages/slides` (`@lion-report/plugin-slides`), keeping Slides-only dependencies (`echarts`, `satori`, `@office-kit/pptx`, macOS Swift tools) out of `v0.1` lockfiles, installs, and CI.

## Rejected Alternatives & Rationale

- **Filtering arbitrary JS at runtime**: rejected because `vm` is not a security boundary and API filtering has a long escape history; declared levels plus static analysis plus CSP are checkable.
- **Keeping Astro as the core renderer**: rejected because zero build-time code in shared assets plus the Guard ban on islands leave only static SSR of ecosystem components, which framework SSR plugins can provide without a second component format and roughly 80 MB of dependencies.
- **Lightning CSS in core**: rejected for core because its ~8.2 MB platform-specific native binary risks cross-platform `npx` installs (and `lightningcss-wasm` is 15.5 MB); pure-JS PostCSS covers core Guard scanning and scoping in < 0.5 MB.
- **`@11ty/webc` as core component engine**: demoted to reference after adoption survey (`docs/research/evidence/infra-landscape-2026-12.md`: ~5k weekly downloads, 0.x, absent from Context7).
- **`markdown-it` / Marpit as a second Markdown parser**: rejected so Report and future HTML Slides share one `unified` / MDAST pipeline, Safe MDX gate, Shiki, KaTeX, and `DESIGN.md` stack.
- **Apache ECharts or `@observablehq/plot` as Demo `0.1` default data-chart plugin**: rejected after primary-source study (`docs/research/evidence/charts-evaluation-2026-12.md`) — `echarts@6.1.0` adds ~60.3 MB unpacked even with `echarts/core`, crashes when `aria` is enabled in Node SSR (`echarts#19191`), and encourages JS callbacks; `@observablehq/plot` requires a JS code API plus virtual DOM rather than pure JSON.
- **Per-key global fallback ("local overrides global")**: rejected because unset keys still leak machine state into output.
- **Speculative `scripts[]` placeholder in `manifest 0.1` and `layout` as a 4th asset kind**: both deferred as premature design — `manifest 0.1` omits `scripts` until L2 is researched (`0.2+`), and `layout.liquid` stays inside `template` until template duplication justifies extraction.
- **Default Shadow DOM on report components**: rejected because Shadow DOM isolates Markdown slot prose inside components (e.g. `<Callout>`) from report theme typography; Light DOM `<lr-*>` Custom Elements plus PostCSS scoping isolate component CSS without breaking slot inheritance.
- **Registry service in v0.1**: deferred; a namespace-to-URL map keeps the seam open.

## Consequences & Downstream Binding

- Amends `P-01` (moves KaTeX and 25-lang precompiled Shiki into core default-on display features, `manifest` `schemaVersion: "0.1"`), `D-02` (hermetic `root` config, 3/4-tier resolution, `lock.json` modding, BCP-47/`locales`), and `D-03` (pure-JS Vanilla pipeline, native Node 24 dev server, 5 plugin slots, Guard/CSP, `add`, in-repo `skills/lion-report/`).
- The Astro baseline findings in `R-01` stay as history while `R-02` records the verified pure-JS replacement parity and calibrated CI performance budgets.
- `S-01`, `S-02`, and `S-03` keep their landed Demo v0 `lattice` anchors until `I-02` M2 code migration lands and re-anchors them (`S-01` unifying runtime props validation under `ajv` Draft 2020-12 standalone `schema.json`).
