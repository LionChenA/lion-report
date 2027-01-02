---
reactor: true
kind: spec
phase: lattice
---
# S-02 · L1 Themes, Liquid Templates, Hermetic Config, BCP-47 & Asset Contract

> Normative specification governing hermetic `ReportConfig`, BCP-47 `locales/`, Frontmatter, pure-data Liquid templates and `DESIGN.md` themes, Lightning CSS `<lr-*>` scoping, generalized `--alt` bilingual merge, local media/SVG inlining, and the 4-tier `@scope/name` `AssetResolver` (`lattice` anchors: `src/core/{config,i18n,tokens,bilingual,media,assets,render/css-scope.ts}` and `assets/{themes,templates}/`). ^s02f10
> Upstream basis: [basis:: [[D-02-themes-templates-bilingual-assets#^d02f10]]] · [basis:: [[D-05-oss-asset-model-trust-and-hermetic-project#^d05f10]]] · [basis:: [[R-01-node24-empirical-probe#^r01f10]]] · [basis:: [[R-02-vanilla-pipeline-probe#^r02f10]]]

## Hermetic `ReportConfig` Policy Layer & BCP-47 Surface Isolation

- `src/core/` SHALL load and validate a `.strict()` `ReportConfig` merged across 3 hermetic build levels (`CLI flags > project .lion-report/config.json > built-in defaults`), never reading `~/.config/lion-report/config.json` during `check` or `build` [anchors:: [src/core/config/index.ts](src/core/config/index.ts)] ^s02a01
  - `schemaVersion?: "0.1"`, `root?: boolean` (presence of `.lion-report/config.json` implies `root: true` and stops upward directory discovery unless `root: false` is explicitly set), `engines?: { lionReport?: string }` (`engine-version-mismatch` exit `2`, downgraded to warning with `--ignore-engines`).
  - `defaults`: `{ lang: BCP-47 ("en"), template: AssetRef ("brief"), theme: AssetRef ("editorial"), toc?: boolean }`.
  - `features`: `{ shiki: boolean (true), katex: "htmlAndMathml" | "mathml" | false ("htmlAndMathml") }`, plus `plugins: Array<string | [string, object]>` and `registries?: Record<"@scope", string | { url, headers? }>`.
  - `limits`: `{ maxImageBytes: int(>=0) (2_097_152), maxTotalImageBytes: int(>=0) (10_485_760) }` (`0` = unlimited), `themeToggle: boolean (true)`, and `print: { bilingualMode: "active" | "both" ("active"), expandDetails: boolean (true), forceLight: boolean (true) }`.
- `canonicalizeBcp47()` SHALL validate language tags via `Intl.getCanonicalLocales()` (`lang-invalid` exit `2`), loading flat UTF-8 `locales/<tag>.json` dictionaries (`exact -> primarySubtag -> "en"`) so report HTML chrome reads only document `lang` while CLI/Workbench UI reads non-output `uiLang` (`--ui-lang > LION_REPORT_LANG > ~/.config uiLang > "en"`) [anchors:: [src/core/i18n/index.ts](src/core/i18n/index.ts)] ^s02a02

## Report Frontmatter & Effective Precedence

- Report Frontmatter SHALL validate against a `.strict()` schema (`frontmatter-invalid` exit `1`): required `title: string(>=1)`, optional `subtitle`, canonical BCP-47 `lang`, `template` (`@scope/kebab-name` or `kebab-name`), `theme` (`@scope/kebab-name`, `kebab-name`, or relative `DESIGN.md` path), `date: YYYY-MM-DD`, `author`, `tags` (`1..8`), `summary`, and `toc: boolean`.
- Effective `theme` SHALL resolve in exact order: `CLI --theme > Frontmatter.theme > explicit project config defaults.theme > resolved TemplateManifest.defaultTheme > built-in "editorial"`.

## Sandboxed Liquid Templates (`brief` & `research`) & Lightning CSS `<lr-*>` Scoping

- Templates and components SHALL render through a 4-point locked `LiquidJS` engine (`strictVariables: true`, `strictFilters: true`, `ownPropertyOnly: true`, `outputEscape: "escape"` with built-in `| raw` stripped), overriding `include`, `render`, `layout`, `block`, and `raw` tags to throw `unsafe-liquid-template` (`exitCode: 1`) and exposing only 22 deterministic filters (UTC `date`), `{% slot %}`, and `{% region toc|content %}`.

- `brief` (`@lion-report/brief`, `defaultToc: false`) renders a single-column (`max-width: 72ch`) layout with collapsible top `<details>` TOC when `toc: true` [anchors:: [assets/templates/brief/layout.liquid](assets/templates/brief/layout.liquid)] ^s02a03
- `research` (`@lion-report/research`, `defaultToc: true`) renders a sticky sidebar TOC (`>= 1024px`, collapsing to `<details>` on mobile and omitted when zero `h2` headings exist) [anchors:: [assets/templates/research/layout.liquid](assets/templates/research/layout.liquid)] ^s02a04
- Every stylesheet MUST pass `lightningcss` AST security scanning (`unsafe-asset-css` exit `1` on syntax errors, `@import`, or disallowed `url(...)`), lowering native CSS Nesting, recursively rejecting `html`/`body`/`:root` inside `:is/:where/:not/:has/:nth-child`, auto-scoping to the Light DOM host tag (`<lr-slug>` / `<lr-scope-slug>`), and minifying deterministically [anchors:: [src/core/render/css-scope.ts](src/core/render/css-scope.ts)] ^s02a05

## Pure-Vanilla `DESIGN.md` Token Compiler & Verified Built-In Palettes

- `src/core/tokens/` SHALL compile `DESIGN.md` YAML frontmatter directly in pure Vanilla TypeScript (100% offline), emitting `--color-*`, `--font-*`, `--text-*`, `--rounded-*`, `--spacing-*` custom properties and native `light-dark()` bindings [anchors:: [src/core/tokens/index.ts](src/core/tokens/index.ts)] ^s02a06
- Built-in theme `editorial` ([editorial/DESIGN.md](../../assets/themes/editorial/DESIGN.md)) binds the verified `#F8F6F1` / `#131312` 12-key light/dark palette via its declarative asset pack [anchors:: [editorial/manifest.json](assets/themes/editorial/manifest.json)] ^s02a07
- Built-in theme `editorial` applies its optional stylesheet overrides via `theme.css` under `lightningcss` guard checks [anchors:: [editorial/theme.css](assets/themes/editorial/theme.css)] ^s02a08
- Built-in theme `technical` ([technical/DESIGN.md](../../assets/themes/technical/DESIGN.md)) binds the verified `#F6F8FA` / `#0D1117` 12-key light/dark palette via its declarative asset pack [anchors:: [technical/manifest.json](assets/themes/technical/manifest.json)] ^s02a09
- Built-in theme `technical` applies its optional stylesheet overrides via `theme.css` under `lightningcss` guard checks [anchors:: [technical/theme.css](assets/themes/technical/theme.css)] ^s02a10

- Appearance defaults to `prefers-color-scheme`; active L1 behaviors (`theme-toggle`, `lang-toggle`, `copy-code`, `tabs`, `sort-table`) follow `emittedHtmlBehaviors ⊆ declaredManifestBehaviors` (`undeclared-behavior` / `unknown-behavior` exit `1`) and inject deduplicated CSP-hashed classic IIFEs wrapping `localStorage` in `try/catch`.

## Generalized BCP-47 `--alt` Bilingual Merge & Local Media Inlining

- When `--alt` is provided, primary and alternate files MUST resolve to distinct canonical BCP-47 tags (`bilingual-lang-conflict` exit `1`), emitting symmetric `.lr-lang-pane[data-lang-pane="<lang>"][data-lr-title="<title>"]` subtrees, `html[data-lr-langs="<A>,<B>"]`, dynamic pane visibility CSS, and `<lang>-<slug>` heading IDs [anchors:: [src/core/bilingual/index.ts](src/core/bilingual/index.ts)] ^s02a11
- Allowed local media extensions are `.png`, `.jpg`/`.jpeg`, `.webp`, `.gif`, and `.svg` (`unsupported-asset-format` exit `1`), rejecting remote URLs (`remote-asset-forbidden`), absolute/`data:` paths (`absolute-asset-path-forbidden`), active SVG payloads (`<script>`, `on*`, `<foreignObject>`, `javascript:` -> `unsafe-svg-forbidden`), and budget breaches (`asset-size-exceeded`) while running optional `MediaOptimizer` plugin hooks before Base64 `data:` inlining [anchors:: [src/core/media/index.ts](src/core/media/index.ts)] ^s02a12

## Pure-Data `manifest.json` (`0.1`), `registry.json` Distribution & 4-Tier `AssetResolver`

- Every asset directory MUST pass strict filename allowlisting (`disallowed-asset-file` exit `1`), ship a `.strict()` `manifest.json` (`schemaVersion: "0.1"`), track ownership in timestamp-free `.lion-report/lock.json` (`builtin | synced | customized | local` -> `<meta name="lion-report-assets">`), and resolve across the 4 hermetic tiers (`CLI > .lion-report/ > Cordis plugins > built-in assets/`), enforcing `asset-dependency-missing` (`exitCode: 2`) and `"override": true` (`component-override-forbidden` exit `1`) [anchors:: [src/core/assets/index.ts](src/core/assets/index.ts)] ^s02a13
- Shareable asset distribution SHALL parse `.strict()` `registry.json` (`schemaVersion: "0.1"`, atomic `items[]`) across 4 address forms (local path, `github:owner/repo[/subpath][@ref][#@scope/name]`, `https://...`, `.lion-report/config.json#registries`), stage downloads in `os.tmpdir()`, transitively resolve `requires.components` and `defaultTheme`, run the full static review gate + overlay `resolveAssetCatalog()` preflight before atomic commit/rollback, protect `customized` local edits during `update` unless `--force`, guard reverse dependencies on `remove`, and support `assets eject` (`derivedFrom` + `override: true` or lockfile detach) [anchors:: [src/core/assets/installer.ts](src/core/assets/installer.ts)] ^s02a14
