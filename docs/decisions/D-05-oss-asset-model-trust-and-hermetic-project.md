---
reactor: true
kind: decision
phase: stone
---
# D-05 · OSS Foundation: Asset Model, Trust, Runtime JS & Hermetic Project

> Crystallizes the open-source `0.1` foundation verdicts (Wayfinder Tickets 05–09, `R-02` empirical probe, and `M2-C` Vite 8 + Lightning CSS toolchain convergence; `phase: stone`, zero open holes). ^d05f10
> Upstream basis: [basis:: [[P-01-context-and-boundaries#^p01f10]]] · [basis:: [[D-02-themes-templates-bilingual-assets#^d02f10]]] · [basis:: [[D-03-core-shell-runtime-and-governance#^d03f10]]] · [basis:: [[R-02-vanilla-pipeline-probe#^r02f10]]]

## Context

Demo v0 was designed for a single owner. Opening the project means strangers install the CLI, and strangers publish and install themes, components, and templates. That shifts the risk from authoring content (covered by the Safe MDX gate) to asset code, and shifts determinism from one machine to many.

## Verdict 1 · Three-Kind Declarative Asset Model, `manifest 0.1` & Zero Build-Time Code

- Assets stay strictly 3 shareable kinds forming an explicit composition DAG: **theme** (pure CSS visual layer: required `DESIGN.md`, optional `theme.css`), **component** (atomic building block: required `template.liquid`, `schema.json`, optional `style.css`), and **template** (need-driven composition: required `layout.liquid`, `style.css`, optional `print.css` and `starter.mdx`, declaring `requires.components` and optional `defaultTheme`).
- Shared assets installed outside the project carrying any file outside their kind's fixed-filename allowlist (such as `.js`, `.ts`, `.astro`, or subdirectories) are rejected (`disallowed-asset-file`, exit `1`); build-time code lives only in core and explicitly configured Cordis plugins.
- Public manifest locks `.strict()` `schemaVersion: "0.1"`: common required `id` (`@scope/kebab-name`), `kind`, `version`, `description`, `license`, `author`, `engines: { lionReport, tokenContract: "0.1" }`, optional `derivedFrom`; component `tagName`, `componentKind`, `slots`, `tokens`, `behaviors?`, `override?`; template `defaultToc`, `requires?`, `defaultTheme?`, `behaviors?`.
- Components and templates render via a 4-point locked `liquidjs` subset (`strictVariables`, `strictFilters`, `ownPropertyOnly`, `outputEscape: "escape"`, `| raw` and filesystem tags `include`/`render`/`layout`/`block`/`raw` disabled, pure filter allowlist, core-trusted `{% slot %}` and `{% region %}` tags), validate props via `ajv` Draft 2020-12, and all 11 built-in assets use this exact pure-data format.

## Verdict 2 · L1 Behavior Library, Mandatory CSP, Lightning CSS Guard & L2 Deferral

- Demo `0.1` ships 5 on-demand deduplicated L1 behaviors (`theme-toggle`, `lang-toggle`, `copy-code`, `tabs`, `sort-table`) pre-bundled via in-memory `vite.build` (`minify: "oxc"`); native HTML/CSS (`<details>`, `:has()`, `overflow-x: auto`) always takes priority.
- `manifest.json` omits `scripts`; templates and components declare `data-lr-behavior="<name>"` and list `<name>` in `behaviors[]`, while core inlines at most one deduplicated IIFE `<script data-lr-behavior-script="<name>">` per active behavior (zero `<script>` tags when unused) and rejects undeclared or unknown behaviors (`exitCode: 1`).
- Every built HTML unconditionally injects `<meta http-equiv="Content-Security-Policy">` (`default-src 'none'; connect-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; script-src <'none' | 'sha256-...'>; base-uri 'none'; form-action 'none'; object-src 'none';`); clickable `<a href>` navigation permits safe external/desktop schemes while forbidding `javascript:`, `vbscript:`, `data:`, and `blob:`, whereas embedded resources remain strictly `data:`-only.
- Single-File Guard runs over `parse5` + `lightningcss` across HTML and inline `<svg>` subtrees, enforcing the closed L1 script allowlist with exact CSP SHA-256 match, zero `on*` handlers, zero `<foreignObject>`/`<lr-dev-workbench>`, zero CSS `@import`, `url(...)` restricted to `data:image/*`, KaTeX `data:font/woff2;base64,*`, or same-document `#fragment` references, and mandatory CSP presence (`single-file-guard-failed`, exit `1`).
- Custom runtime scripts (L2) stay deferred to `0.2+`.

## Verdict 3 · Vanilla Single-File Compiler + Vite 8 & Lightning CSS Toolchain

- The report compiler is pure Vanilla TypeScript over `unified` / MDAST (retiring Astro 7 and unifying Report and future HTML Slides on one parser pipeline).
- Components mount inside Light DOM Custom Element hosts (`<lr-callout>`, `<lr-acme-card>`) with `lightningcss` lowering native CSS Nesting (`Features.Nesting`), recursively rejecting `html`/`body`/`:root` at every selector depth (including inside `:is()`, `:where()`, `:not()`, `:has()`, `:nth-child(... of S)`), auto-scoping selectors to the host tag, and minifying/deduplicating merged stylesheets (`minify: true`).
- Dev preview and ecosystem integration run on Vite 8 (`lion-report/vite`, `vite@8.4.1` + `lightningcss@1.33.0`) providing `< 5 ms` zero-reload `lr:css-update` theme/CSS HMR, `server.ssrLoadModule` `.ts` Cordis plugin hot-reload, and a dev-only Shadow DOM `<lr-dev-workbench>` client served through Vite's Oxc pipeline (physically absent from `buildReport()`).
- Framework SSR adapters (React, Vue, Svelte) remain community Cordis plugins compiling into the same single-file output contract.

## Verdict 4 · Hermetic Project, First-Class Asset Customization & Extensible i18n

- Presence of `.lion-report/config.json` implies `"root": true` (opt-out only via `"root": false`); `check`/`build` never read `~/.config/lion-report/config.json`, confining user-level config strictly to non-output CLI preferences (`dev.open`, `dev.port`, `uiLang`) and `init` seed defaults.
- Build-affecting `ReportConfig` resolves across 3 tiers (`CLI > Frontmatter > project .lion-report/config.json > built-in defaults`), and `AssetResolver` across 4 tiers (`1: CLI path > 2: project .lion-report/ > 3: Cordis plugin asset packs > 4: built-in assets/`); unsatisfied `engines` fail with `engine-version-mismatch` (exit `2`, downgraded via `--ignore-engines`).
- Timestamp-free `.lion-report/lock.json` (`schemaVersion: "0.1"`) tracks SHA-256 digests and derives 4 states (`builtin | synced | customized | local`), appending `+local` in `<meta name="lion-report-assets">` when `customized`.
- Builds enforce byte-for-byte determinism across differing `TZ`/`LC_ALL` environments, and all language fields use canonical BCP-47 tags (`Intl.getCanonicalLocales()`, default `"en"`) backed by `locales/<bcp47>.json` (`document lang` isolated from CLI/Workbench `uiLang`).

## Verdict 5 · Shadcn-Style Distribution, Atomic Review Gate, `registries` Seam & In-Repo Skill

- Community GitHub asset repos expose a `.strict()` `registry.json` (`schemaVersion: "0.1"`, atomic `items[]`); `lion-report add` stages items and transitive `requires.components` atomically in `os.tmpdir()` over Node native `fetch`, running every static security gate (`manifest 0.1`, fixed-filename allowlist, `DESIGN.md`/`schema.json`, locked `liquidjs` parse, L1 `behaviors[]`, `lightningcss` CSS guard) before writing (multi-asset `bundles[]` and upstream drift probes defer to `v0.2+`).
- Lifecycle completes with `update` (protecting `customized` assets), `remove`, and `assets eject`, optional project `registries` namespace mapping (used strictly in `add`/`update`), and static in-repo `skills/lion-report/` guidance.

## Verdict 6 · Per-Plugin Storage Ledger, Display Admission Gate & Two-Species Extensions

- Production dependencies and compiled `dist/` files are partitioned across explicit units in `scripts/verify-hygiene.ts` (`USS/PSS` + 4 KiB physical blocks with exact `PSS` conservation): pure-JS units enforce `0` native binaries and `0` `postcss*` packages, while `lion-report:vite-toolchain` strictly allowlists only Vite 8 / Rolldown / Lightning CSS / fsevents `.node` N-API bindings.
- Default-on core display capabilities obey the 4-point admission gate (broad need, deterministic offline output, lazy zero-cost when unused, `features.*` toggle): 25-lang precompiled pure-JS Shiki (`@shikijs/engine-javascript`) and lazy KaTeX (`htmlAndMathml` with on-demand 20-`woff2` inlining, `mathml`, or `false`).
- External extensions split into **shareable pure-data assets** (`add` + `lock.json`) and **Cordis 4 capability plugins** (`config.plugins[]` mounted via `ctx.use()` across 5 standard slots, validated against `StandardSchemaV1` -> `plugin-config-invalid` exit `2`), with optional first-party `@lion-report/plugin-{vega,graphviz}` in `M3` and `lion-slide` isolated to `v0.2`.

## Rejected Alternatives & Rationale

- **Filtering arbitrary JS in `vm` or keeping Astro 7 (~80 MB) in core**: rejected for security boundary weakness and redundant component/dependency weight.
- **Hand-rolled `node:http` + SSE dev server & 3-package PostCSS stack**: superseded in `M2-C` after empirical evaluation showed Vite 8 already bundles `lightningcss` and `rolldown`/`oxc`; converging onto Vite 8 + Lightning CSS removes custom bundler/HMR code and unifies CSS parsing, nesting, recursive selector guarding, and minification on one Rust engine.
- **`markdown-it`/Marpit, ECharts in core, global config fallback, Shadow DOM on report components, or `scripts[]` in `manifest 0.1`**: rejected to preserve single-pipeline parity, lean installs, hermetic builds, slot typography inheritance, and L1 CSP safety.

## Consequences & Downstream Binding

- Binds `S-01` (closed catalog, `ajv` Draft 2020-12 `schema.json`, Safe MDX gate + `SyntaxExtension`), `S-02` (hermetic `ReportConfig`, BCP-47 `locales/`, Liquid templates, `lightningcss` scoping, 4-tier `AssetResolver`), and `S-03` (Cordis 4 plugin host, Vite 8 dev server & workbench, Single-File Guard, storage ledger).
