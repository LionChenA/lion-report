---
reactor: true
id: D-02
kind: decision
phase: stone
depends_on: [P-01, R-01]
ack:
  P-01: 2c97017825c4866a
  R-01: 32a6de5baf21b529
---
# D-02 · Pillar 2: Orthogonal Assets, Matrix, Policy Config, Bilingual & Media

> Crystallizes Pillar 2 architecture verdicts (Grill Q4, Q5, Q6, Q9, Q10 and Wayfinder Ticket 03) on top of `P-01` boundaries and `R-01` Astro 7 image-inlining findings. Governs L1 design tokens, templates, user policy config, bilingual merge, offline media, and asset resolution.

## Context & Pillar Scope

Static single-file reports must remain aesthetically consistent across themes, layouts, languages, and print media without hardcoding user preferences into immovable constants. Separating themes, templates, and components as versioned community-neutral assets lets users tune operational knobs while preserving strict offline and security guarantees. This pillar locks down the visual, configuration, bilingual, media, and packaging contracts.

## Verdict 1 · 2x2 Validation Matrix & Pure-Vanilla `DESIGN.md` Parsing

Demo v0 ships an orthogonal 2x2 built-in matrix — templates `brief` | `research` crossed with themes `editorial` | `technical` — plus direct external `--theme ./DESIGN.md` passthrough:

- Built-in themes adhere to Track A's 12 light / 12 dark flat semantic color roles and offline local font stacks, passing `@google/design.md lint` with 0 errors and 0 warnings as the dev/CI spec gate.
- Build-time token compilation parses `DESIGN.md` YAML frontmatter directly in pure Vanilla TypeScript (zero runtime `npx` dependency) and emits CSS custom properties with native `light-dark()` bindings plus an optional `auto/light/dark` toggle.

## Verdict 2 · 4-Level Configurable `ReportConfig` vs Permanent Safety Rails

Operational policy stays configurable through a `.strict()` Zod `ReportConfig` merged in 4-level precedence (`CLI flags > project .lion-report/config.json > user ~/.config/lion-report/config.json > built-in defaults`), while Frontmatter requires only `title`:

- Users may tune `defaults` (`lang`, `template`, `theme`, `toc`), `limits` (`maxImageBytes` default `2 MiB`, `maxTotalImageBytes` default `10 MiB`, `0` = unlimited), `themeToggle`, and `print` (`bilingualMode`, `expandDetails`, `forceLight`).
- Core safety rails (Safe MDX AST gate, closed active catalog, SVG active-content rejection, zero `client:*`, zero external network requests) remain non-configurable in Demo v0.

## Verdict 3 · Dual-File `--alt` Bilingual Merge & Unified `load()` Media Sandbox

Reports remain single-language (`zh` or `en`) per source file; `build report.zh.md --alt report.en.md` merges symmetric `[data-lang-pane]` subtrees with language-prefixed heading IDs and a ~10-line native `中 / EN` toggle. Local relative-path media (`.png`, `.jpg`/`.jpeg`, `.webp`, `.gif`, `.svg`) are validated, statically scanned for unsafe SVG constructs, and uniformly inlined as `<img src="data:...">` at `load()` time — the sole Astro 7 single-file mechanism verified in `R-01`.

## Verdict 4 · Open-Source Manifests & 5-Level `AssetResolver`

Built-in and external asset packs live under `{themes,components,templates}/` with `.strict()` `manifest.json` (`schemaVersion: 1`) files and zero relative imports into `src/core/*`. `AssetResolver` resolves in 5 tiers (`CLI explicit > .lion-report/ > ~/.config/lion-report/ > Cordis plugins > built-in`), rejecting same-tier duplicates and requiring explicit `"override": true` for cross-tier component overrides.

## Rejected Alternatives & Rationale

- **Interleaved single-file `:::lang{zh}` bilingual syntax**: rejected because it clutters prose diffs and introduces non-standard L2 syntax.
- **Runtime `npx @google/design.md` invocation**: rejected for breaking offline determinism and adding network/process overhead to every build.
- **Inline `<svg>` DOM injection**: rejected because embedded `<svg>` elements risk script execution and cross-diagram ID collisions; `<img src="data:image/svg+xml;base64,...">` enforces browser sandboxing uniformly.
- **Astro `assetsInlineLimit` / `passthroughImageService()`**: rejected as empirically insufficient under Astro 7 (`R-01`).
- **Mermaid, KaTeX, remote webfonts, complex image transcoding**: deferred to Roadmap as deterministic incremental plugins per `P-01`.

## Consequences & Downstream Binding

- Binds `S-02` (`docs/specs/S-02-l1-themes-templates-bilingual-assets.md`) as the single normative spec for `src/core/{config,tokens,assets}` and `assets/`.
- Changes to themes, templates, config defaults, or asset resolution propagate to `S-02` and downstream `S-03`, without disturbing `S-01` AST gate rules or `I-01`.
