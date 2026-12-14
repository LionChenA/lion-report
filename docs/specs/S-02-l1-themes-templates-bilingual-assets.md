---
reactor: true
id: S-02
kind: spec
phase: lattice
depends_on: [D-02, R-01]
anchors:
  - path: "src/core/config/index.ts"
    co_change: true
  - path: "src/core/tokens/index.ts"
    co_change: true
  - path: "src/core/bilingual/index.ts"
  - path: "src/core/media/index.ts"
    co_change: true
  - path: "src/core/assets/index.ts"
    co_change: true
  - path: "assets/themes/editorial/DESIGN.md"
  - path: "assets/themes/technical/DESIGN.md"
  - path: "assets/templates/brief/Template.astro"
  - path: "assets/templates/research/Template.astro"
ack:
  D-02: 5a2d23bfc9e7152c
  R-01: 32a6de5baf21b529
  "src/core/assets/index.ts": f10d529c1197b615
  "src/core/config/index.ts": 8a65280285a2a207
  "src/core/media/index.ts": 7dd2cc3ce2ef7e50
  "src/core/tokens/index.ts": caad321c5a7e65e0
---
# S-02 · L1 Themes, Templates, Policy Config, Bilingual & Asset Contract

> Crystallized normative specification from Wayfinder Ticket 03 (`phase: stone`, zero open holes). Governs `ReportConfig`, Frontmatter, built-in templates and `DESIGN.md` themes, dual-file `--alt` bilingual merge, local media/SVG inlining, and 5-level `AssetResolver`; `lattice` anchors: `src/core/{config,tokens,bilingual,media,assets}` and `assets/{themes,templates}/`.

## ReportConfig Policy Layer & Precedence

- `src/core/` SHALL load and validate a `.strict()` Zod `ReportConfig` merged in 4-level precedence (`CLI flags > project .lion-report/config.json > user ~/.config/lion-report/config.json > built-in defaults`), also accepted directly by programmatic `src/core/` entrypoints:
  - `defaults`: `{ lang: "zh" | "en" ("zh"), template: string ("brief"), theme: string ("editorial"), toc?: boolean }`
  - `limits`: `{ maxImageBytes: int(>=0) (2_097_152 = 2 MiB), maxTotalImageBytes: int(>=0) (10_485_760 = 10 MiB) }` where `0` disables the respective ceiling.
  - `themeToggle`: `boolean` (`true`).
  - `print`: `{ bilingualMode: "active" | "both" ("active"), expandDetails: boolean (true), forceLight: boolean (true) }`.
- Non-configurable Demo v0 safety rails MUST stay active regardless of `ReportConfig`: Safe MDX 5-node AST gate and closed active catalog (`S-01`), SVG active-content rejection, zero `client:*` islands, and zero external network requests.

## Report Frontmatter Contract

- Report Frontmatter SHALL validate against a `.strict()` Zod schema and fail with `frontmatter-invalid` on unknown or malformed fields.
- Only `title: string(min 1)` is required; optional fields are `subtitle: string(>=1)`, `lang: "zh" | "en"`, `template: /^[a-z][a-z0-9-]*$/`, `theme: string(>=1)` (built-in/resolved name or relative `DESIGN.md` path), `date: /^\d{4}-\d{2}-\d{2}$/` (when omitted, the date bar is hidden so builds remain byte-deterministic), `author: string(>=1)`, `tags: array(string(>=1)).max(8)`, `summary: string(>=1)`, and `toc: boolean` (falling back to `config.defaults.toc ?? templateManifest.defaultToc`).
- Effective build options SHALL resolve in order `CLI flags > Frontmatter > ReportConfig (project > user > built-in)`.

## Built-In Template Skeletons (`brief` & `research`)

- `brief` (`defaultToc: false`) SHALL render a compact single-column (`max-width: 72ch`) skeleton with Header (`<h1>`, optional `subtitle` and metadata), optional `summary` band, prose body, and minimal Footer; when `toc: true` is resolved, it SHALL render a top collapsible `<details>` TOC with no sidebar.
- `research` (`defaultToc: true`) SHALL render a generous Header, optional `summary` lead card, sticky sidebar TOC (`>= 1024px`, `h2` + `h3`, auto-collapsing to top `<details>` below `1024px`, zero JS, omitted when no `h2` headings exist), a `68ch-75ch` prose column with safe horizontal scroll on wide blocks (`Compare`, `KpiGrid`, `Figure width="wide"`, tables) and root `overflow-x: clip`, plus Footer.
- The template Header SHALL render the sole `<h1>` from Frontmatter `title`; body prose should start at `##` (H2), and any raw `#` H1 in body content SHALL emit a non-blocking warning.

## Pure-Vanilla `DESIGN.md` Token Compiler & Verified Built-In Palettes

- `src/core/tokens.ts` SHALL parse `DESIGN.md` YAML frontmatter directly in pure Vanilla TypeScript (zero build-time `npx` dependency, 100% offline-safe), emitting `--color-*`, `--font-*`, `--text-*`, `--rounded-*`, `--spacing-*` custom properties plus native `light-dark()` semantic role bindings; `@google/design.md lint` stays the dev/CI spec gate (0 errors, 0 warnings, WCAG >= 4.5:1).
- Light/dark appearance SHALL default to `prefers-color-scheme`; when `config.themeToggle` is `true`, the Header renders a toggle cycling `auto / light / dark` via `html[data-theme]` using a ~5-line inline script wrapping `localStorage` in `try/catch` for `file://` safety.
- Built-in verified palettes (12 light / 12 dark flat semantic keys, 100% offline local font stacks):
  - `editorial` (default, warm paper; serif display/heading `Georgia, "Songti SC", "Noto Serif CJK SC", serif`, sans body `1rem / 1.7`, mono `0.875rem / 1.55`; radii `4/8/12px`, `xl: 48px`):
    - Light: `bg:#F8F6F1 fg:#1A1917 card:#FFFFFF muted:#EFECE4 muted-fg:#52504A border:#DAD5C9 primary:#1D4058 on-primary:#F8F6F1 accent:#A83E28 on-accent:#FFFFFF destructive:#B42318 on-destructive:#FFFFFF`
    - Dark: `bg:#131312 fg:#EDEAE2 card:#1B1A18 muted:#242320 muted-fg:#B0ABA0 border:#33312C primary:#82B3D6 on-primary:#0E1922 accent:#E8826B on-accent:#1B0D0A destructive:#F2746B on-destructive:#1C0B0A`
  - `technical` (cool slate; geometric sans headings + body `1rem / 1.6`, mono `0.875rem / 1.5` with `tabular-nums`; radii `2/4/8px`, `xl: 40px`):
    - Light: `bg:#F6F8FA fg:#161B22 card:#FFFFFF muted:#EAEEF2 muted-fg:#4B5563 border:#D0D7DE primary:#1F4E8C on-primary:#FFFFFF accent:#9A5510 on-accent:#FFFFFF destructive:#C1292E on-destructive:#FFFFFF`
    - Dark: `bg:#0D1117 fg:#E6EDF3 card:#161B22 muted:#21262D muted-fg:#9BA6B2 border:#30363D primary:#79B8FF on-primary:#0B1626 accent:#E5A44D on-accent:#1C1206 destructive:#F47067 on-destructive:#1F0B0A`

## Dual-File `--alt` Bilingual Merge & Print Behavior

- When `--alt` is provided, primary and alternate files MUST declare distinct `lang` values (`zh` vs `en`, failing with `bilingual-lang-conflict` if identical) and share one resolved `template` and `theme` (`CLI > primary Frontmatter > ReportConfig`).
- Bilingual builds SHALL emit symmetric `[data-lang-pane="zh"]` and `[data-lang-pane="en"]` subtrees, each owning its Header, TOC, body, and Footer, with language-prefixed heading IDs (`zh-<slug>` / `en-<slug>`, keeping unprefixed `<slug>` in monolingual builds).
- A Header `中 / EN` button (~10-line inline script) SHALL sync `html[data-active-lang]`, `document.documentElement.lang`, and `document.title` (from `data-title-zh` / `data-title-en`), defaulting to the primary file's `lang`.
- `@media print` rules SHALL honor `config.print`: by default printing only the active language (`bilingualMode: "active"`), hiding interactive toggles and sticky sidebar TOC, expanding `<details>` (`expandDetails: true`), and forcing the light paper palette (`forceLight: true`).

## Local Media & SVG Inlining Security

- Allowed local image formats are `.png`, `.jpg`/`.jpeg`, `.webp`, `.gif`, and `.svg`; any other extension SHALL hard-fail with `unsupported-asset-format`.
- Every `.svg` file MUST pass static inspection rejecting `<script>`, `on*` handlers, and `<foreignObject>` (`unsafe-svg-forbidden`); all accepted raster and `.svg` files SHALL be base64-encoded uniformly as `<img src="data:...">` at `load()` time (`R-01`).
- Paths resolve relative to the current `.md`/`.mdx` file's directory; `http://`/`https://` URLs SHALL fail with `remote-asset-forbidden`, absolute filesystem paths with `absolute-asset-path-forbidden`, missing or unreadable files with `asset-not-found` (reporting resolved path), and breaches of non-zero `config.limits.maxImageBytes` or `maxTotalImageBytes` with `asset-size-exceeded`.

## Asset `manifest.json` (`schemaVersion: 1`) & 5-Level `AssetResolver`

- Every asset directory SHALL ship a `.strict()` Zod `discriminatedUnion("kind", ...)` `manifest.json` with common fields `schemaVersion: 1`, semver `version`, `description` (`>=1`), and safe relative `entry` (forbidding leading `/` or `..`):
  - `theme`: kebab-case `name`, optional safe relative `extraCss`.
  - `template`: kebab-case `name`, required `defaultToc: boolean`.
  - `component`: PascalCase `name` (matching `defineReportPrimitive.name`), optional `override?: boolean` (default `false`).
- `AssetResolver` SHALL resolve assets in 5-level precedence (highest first): `1. CLI explicit path/flag` > `2. project .lion-report/{themes,components,templates}/` > `3. user ~/.config/lion-report/{themes,components,templates}/` > `4. Cordis plugin assets` > `5. built-in assets/{themes,components,templates}/`.
- Duplicate asset names within the **same tier** SHALL hard-fail (`duplicate-asset` / `duplicate-primitive`); across tiers, `theme` and `template` allow higher-tier override, whereas `component` override requires explicit `"override": true` in `manifest.json` (failing with `component-override-forbidden` otherwise).
