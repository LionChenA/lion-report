---
reactor: true
kind: decision
phase: stone
---
# D-02 · Pillar 2: Orthogonal Assets, Matrix, Policy Config, Bilingual & Media

> Crystallizes Pillar 2 architecture verdicts (Wayfinder Ticket 03, amended by `D-05` OSS `0.1` hermetic asset, config, modding, and BCP-47 i18n contracts) governing L1 design tokens, declarative asset kinds, hermetic policy config, bilingual/i18n dictionaries, offline media, and asset resolution. ^d02f10
> Upstream basis: [basis:: [[P-01-context-and-boundaries#^p01f10]]] · [basis:: [[R-01-node24-empirical-probe#^r01f10]]]

## Context & Pillar Scope

Static single-file reports must remain aesthetically consistent across themes, layouts, languages, and print media without hardcoding user preferences into immovable constants. Separating themes, templates, and components as versioned community-neutral assets lets users tune operational knobs while preserving strict offline and security guarantees. This pillar locks down the visual, configuration, bilingual, media, and packaging contracts.

## Verdict 1 · 2x2 Validation Matrix & Pure-Vanilla `DESIGN.md` Parsing

Demo v0 ships an orthogonal 2x2 built-in matrix — templates `brief` | `research` crossed with themes `editorial` | `technical` — plus direct external `--theme ./DESIGN.md` passthrough:

- Built-in themes adhere to Track A's 12 light / 12 dark flat semantic color roles and offline local font stacks, validated offline at build and CI time by `compileDesignMdTokens` (with external `@google/design.md lint` usable as an optional theme-author check).
- Build-time token compilation parses `DESIGN.md` YAML frontmatter directly in pure Vanilla TypeScript (zero runtime `npx` dependency) and emits CSS custom properties with native `light-dark()` bindings plus an optional `auto/light/dark` toggle.

## Verdict 2 · Hermetic 3-Tier `ReportConfig` vs Non-Output Global Preferences

Build-affecting policy stays configurable through a `.strict()` `ReportConfig` merged in 3 hermetic tiers (`CLI flags > Frontmatter > project .lion-report/config.json > built-in defaults`), where presence of `.lion-report/config.json` implicitly sets `"root": true` (stopping upward and global lookup unless `"root": false`):

- Users may tune `defaults` (`lang` BCP-47 default `"en"`, `template`, `theme`, `toc`), `features` (`shiki`, `katex`: `"htmlAndMathml" | "mathml" | false`), `limits` (`maxImageBytes` `2 MiB`, `maxTotalImageBytes` `10 MiB`), `themeToggle`, `print`, `plugins`, and `registries`.
- User `~/.config/lion-report/config.json` is restricted strictly to non-output CLI preferences (`dev.open`, `dev.port`, `uiLang`) and `init` seed defaults so builds stay byte-for-byte deterministic across machines and timezones.
- Core safety rails (Safe MDX AST gate, closed active catalog, SVG active-content rejection, Single-File Guard, mandatory `<meta>` CSP, zero external network requests) remain non-configurable.

## Verdict 3 · BCP-47 i18n, `--alt` Bilingual Merge & Offline Media Sandbox

All language fields use canonical BCP-47 tags (`Intl.getCanonicalLocales()`, default `"en"`), backed by flat `locales/<bcp47>.json` dictionaries (`en` + `zh` in `0.1`) that drive report chrome strictly from document `lang` while CLI/Workbench UI follows non-output `uiLang`.
Dual-file `build a.mdx --alt b.mdx` requires two distinct canonical tags and merges `[data-lang-pane]` subtrees with language-prefixed heading IDs and the `lang-toggle` L1 behavior.
Local relative-path media (`.png`, `.jpg`/`.jpeg`, `.webp`, `.gif`, `.svg`) are statically scanned for unsafe SVG constructs and inlined as `data:` URIs, while optional Cordis `codeBlock` chart plugins (`@lion-report/plugin-vega`, `@lion-report/plugin-graphviz`) emit Guard-sanitized, ID-namespaced (`lr-svg-<index>-*`) static inline `<svg>` binding `DESIGN.md` CSS custom properties.

## Verdict 4 · Three-Kind `manifest 0.1` Assets, 4-Tier `AssetResolver` & `lock.json`

Built-in (`assets/`) and vendored (`.lion-report/`) assets follow three declarative kinds (`theme`, `component`, `template`) with fixed-filename allowlists, zero build-time code, and `.strict()` `manifest.json` (`schemaVersion: "0.1"`, `engines` mismatch exiting `2`).
`AssetResolver` resolves in 4 hermetic tiers (`CLI path > project .lion-report/ > project-enabled Cordis plugins > built-in assets/`), rejecting same-tier duplicates and requiring `"override": true` for cross-tier overrides.
Timestamp-free `.lion-report/lock.json` tracks upstream SHA-256 provenance across `synced`, `customized` (`+local` `<meta>` provenance, protected on `update`), and `local`/`ejected` states.

## Rejected Alternatives & Rationale

- **Interleaved single-file `:::lang{zh}` bilingual syntax**: rejected because it clutters prose diffs and introduces non-standard L2 syntax.
- **Runtime `npx @google/design.md` invocation**: rejected for breaking offline determinism and adding network/process overhead to every build.
- **Raw author-supplied inline `<svg>` DOM injection**: rejected for untrusted local media because unnamespaced `.svg` files risk script execution and cross-diagram ID collisions (`<img src="data:image/svg+xml;base64,...">` sandboxes local `.svg` media uniformly, whereas explicit Cordis `codeBlock` chart plugins emit Guard-sanitized, ID-prefixed inline `<svg>` so `DESIGN.md` light/dark CSS variables react live).

- **Astro `assetsInlineLimit` / `passthroughImageService()`**: rejected as empirically insufficient under Astro 7 (`R-01`).
- **Per-key global config fallback**: rejected because unset project keys would leak `~/.config` machine state into build output.
- **Mermaid, remote webfonts, complex image transcoding in core**: deferred to optional capability plugins (`v0.2+`) per `P-01` and `D-05`.

## Consequences & Downstream Binding

- Binds `S-02` (`docs/specs/S-02-l1-themes-templates-bilingual-assets.md`), re-anchored at `lattice` across `src/core/{config,i18n,tokens,bilingual,media,assets,render/css-scope.ts}`, `locales/`, and `assets/{themes,templates}/`.
