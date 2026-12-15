---
reactor: true
id: S-02
kind: spec
phase: lattice
depends_on: [D-02, D-05, R-01, R-02]
anchors:
  - path: "src/core/config/index.ts"
    co_change: true
  - path: "src/core/i18n/index.ts"
  - path: "src/core/tokens/index.ts"
    co_change: true
  - path: "src/core/bilingual/index.ts"
  - path: "src/core/media/index.ts"
    co_change: true
  - path: "src/core/assets/index.ts"
    co_change: true
  - path: "src/core/render/css-scope.ts"
  - path: "assets/themes/editorial/DESIGN.md"
  - path: "assets/themes/technical/DESIGN.md"
  - path: "assets/templates/brief/layout.liquid"
  - path: "assets/templates/research/layout.liquid"
ack:
  D-02: 5a2d23bfc9e7152c
  R-01: 32a6de5baf21b529
  "src/core/assets/index.ts": f10d529c1197b615
  "src/core/config/index.ts": 8a65280285a2a207
  "src/core/media/index.ts": 7dd2cc3ce2ef7e50
  "src/core/tokens/index.ts": caad321c5a7e65e0
---
# S-02 · L1 Themes, Liquid Templates, Hermetic Config, BCP-47 & Asset Contract

> Normative specification governing hermetic `ReportConfig`, BCP-47 `locales/`, Frontmatter, pure-data Liquid templates and `DESIGN.md` themes, Lightning CSS `<lr-*>` scoping, generalized `--alt` bilingual merge, local media/SVG inlining, and the 4-tier `@scope/name` `AssetResolver`; `lattice` anchors: `src/core/{config,i18n,tokens,bilingual,media,assets,render/css-scope.ts}` and `assets/{themes,templates}/`.

## Hermetic `ReportConfig` Policy Layer & BCP-47 Surface Isolation

- `src/core/` SHALL load and validate a `.strict()` `ReportConfig` merged across 3 hermetic build levels (`CLI flags > project .lion-report/config.json > built-in defaults`), never reading `~/.config/lion-report/config.json` during `check` or `build`:
  - `schemaVersion?: "0.1"`, `root?: boolean` (presence of `.lion-report/config.json` implies `root: true` and stops upward directory discovery unless `root: false` is explicitly set), `engines?: { lionReport?: string }` (`engine-version-mismatch` exit `2`, downgraded to warning with `--ignore-engines`).
  - `defaults`: `{ lang: BCP-47 ("en"), template: AssetRef ("brief"), theme: AssetRef ("editorial"), toc?: boolean }`.
  - `features`: `{ shiki: boolean (true), katex: "htmlAndMathml" | "mathml" | false ("htmlAndMathml") }`, plus `plugins: Array<string | [string, object]>` and `registries?: Record<"@scope", string | { url, headers? }>`.
  - `limits`: `{ maxImageBytes: int(>=0) (2_097_152), maxTotalImageBytes: int(>=0) (10_485_760) }` (`0` = unlimited), `themeToggle: boolean (true)`, and `print: { bilingualMode: "active" | "both" ("active"), expandDetails: boolean (true), forceLight: boolean (true) }`.
- `canonicalizeBcp47()` SHALL validate language tags via `Intl.getCanonicalLocales()` (`lang-invalid` exit `2`), loading flat UTF-8 `locales/<tag>.json` dictionaries with fallback `exact -> primarySubtag -> "en"`; report HTML chrome reads only document `lang`, whereas CLI hints and Dev Workbench read non-output `uiLang` (`--ui-lang > LION_REPORT_LANG > ~/.config uiLang > "en"`).

## Report Frontmatter & Effective Precedence

- Report Frontmatter SHALL validate against a `.strict()` schema (`frontmatter-invalid` exit `1`): required `title: string(>=1)`, optional `subtitle`, canonical BCP-47 `lang`, `template` (`@scope/kebab-name` or `kebab-name`), `theme` (`@scope/kebab-name`, `kebab-name`, or relative `DESIGN.md` path), `date: YYYY-MM-DD`, `author`, `tags` (`1..8`), `summary`, and `toc: boolean`.
- Effective `theme` SHALL resolve in exact order: `CLI --theme > Frontmatter.theme > explicit project config defaults.theme > resolved TemplateManifest.defaultTheme > built-in "editorial"`.

## Sandboxed Liquid Templates (`brief` & `research`) & Lightning CSS `<lr-*>` Scoping

- Templates and components SHALL render through a 4-point locked `LiquidJS` engine (`strictVariables: true`, `strictFilters: true`, `ownPropertyOnly: true`, `outputEscape: "escape"` with built-in `| raw` stripped), overriding `include`, `render`, `layout`, `block`, and `raw` tags to throw `unsafe-liquid-template` (`exitCode: 1`) and exposing only 22 deterministic filters (UTC `date`), `{% slot %}`, and `{% region toc|content %}`.
- `brief` (`@lion-report/brief`, `defaultToc: false`) renders a single-column (`max-width: 72ch`) layout with collapsible top `<details>` TOC when `toc: true`; `research` (`@lion-report/research`, `defaultToc: true`) renders a sticky sidebar TOC (`>= 1024px`, collapsing to `<details>` on mobile and omitted when zero `h2` headings exist).
- Every stylesheet MUST pass `lightningcss` AST security scanning (`unsafe-asset-css` exit `1` on syntax errors, `@import`, or non-`data:`/non-`#fragment` `url(...)`); component `style.css` lowers native CSS Nesting (`Features.Nesting`), recursively rejects `html`/`body`/`:root` at every selector depth (including inside `:is`, `:where`, `:not`, `:has`, `:nth-child(... of S)`), auto-scopes to its Light DOM host tag (`@lion-report/<slug>` -> `<lr-slug>`, `@<scope>/<slug>` -> `<lr-scope-slug>`) across top-level, `@media`, `@supports`, and `@container` rules, and merges stylesheets deterministically under `minify: true`.

## Pure-Vanilla `DESIGN.md` Token Compiler & Verified Built-In Palettes

- `src/core/tokens/` SHALL compile `DESIGN.md` YAML frontmatter directly in pure Vanilla TypeScript (100% offline), emitting `--color-*`, `--font-*`, `--text-*`, `--rounded-*`, `--spacing-*` custom properties and native `light-dark()` bindings across the verified `editorial` (`#F8F6F1` / `#131312`) and `technical` (`#F6F8FA` / `#0D1117`) 12-key light/dark palettes.
- Appearance defaults to `prefers-color-scheme`; active L1 behaviors (`theme-toggle`, `lang-toggle`, `copy-code`, `tabs`, `sort-table`) follow the one-way subset rule (`emittedHtmlBehaviors ⊆ declaredManifestBehaviors`, failing with `undeclared-behavior` or `unknown-behavior` exit `1`) and inject deduplicated CSP-hashed classic IIFEs wrapping `localStorage` in `try/catch`.

## Generalized BCP-47 `--alt` Bilingual Merge & Local Media Inlining

- When `--alt` is provided, primary and alternate files MUST resolve to distinct canonical BCP-47 tags (`bilingual-lang-conflict` exit `1`), emitting symmetric `.lr-lang-pane[data-lang-pane="<lang>"][data-lr-title="<title>"]` subtrees, `html[data-lr-langs="<A>,<B>"]`, dynamic pane visibility CSS, and `<lang>-<slug>` heading IDs.
- Allowed local media extensions are `.png`, `.jpg`/`.jpeg`, `.webp`, `.gif`, and `.svg` (`unsupported-asset-format` exit `1`), rejecting remote URLs (`remote-asset-forbidden`), absolute/`data:` paths (`absolute-asset-path-forbidden`), active SVG payloads (`<script>`, `on*`, `<foreignObject>`, `javascript:` -> `unsafe-svg-forbidden`), and budget breaches (`asset-size-exceeded`) while running optional `MediaOptimizer` plugin hooks before Base64 `data:` inlining.

## Pure-Data `manifest.json` (`0.1`), `lock.json` Provenance & 4-Tier `AssetResolver`

- Every asset directory MUST pass strict filename allowlisting (`disallowed-asset-file` exit `1` on subdirectories, `.astro`, `.js`, `.ts`, or unallowlisted files; ignoring `.DS_Store`/`Thumbs.db`) and ship a `.strict()` `manifest.json` (`schemaVersion: "0.1"`, scoped `id: "@scope/kebab-name"`, `version`, `description`, `license`, `author`, `engines: { lionReport, tokenContract: "0.1" }`, optional `derivedFrom`).
- `.lion-report/lock.json` (`schemaVersion: "0.1"`, timestamp-free SHA-256 directory & file digests) derives 4 ownership states (`builtin | synced | customized | local`), recorded in `<meta name="lion-report-assets">` (appending `+local` when `customized`).
- `AssetResolver` resolves across 4 hermetic tiers (`1. CLI explicit path` > `2. project .lion-report/{themes,components,templates}/` [1-level and 2-level `@scope/<name>/`] > `3. Cordis plugin asset packs` > `4. built-in assets/`): bare short names disambiguate to the highest winning tier (failing with `ambiguous-asset-name` exit `2` on same-tier multi-scope ties), template `requires.components` enforces `asset-dependency-missing` (`exitCode: 2`), and cross-tier component `tagName` overrides require `"override": true` (`component-override-forbidden` exit `1`).
