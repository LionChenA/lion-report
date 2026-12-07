---
reactor: true
id: S-03
kind: spec
phase: lattice
depends_on: [D-03, R-01, S-01, S-02]
anchors:
  - path: "src/core/guard/index.ts"
    co_change: true
  - path: "src/core/build/index.ts"
    co_change: true
  - path: "src/core/workspace/index.ts"
  - path: "src/renderer/astro/src/pages/index.astro"
  - path: "src/cordis/index.ts"
    co_change: true
  - path: "src/bin/cli.ts"
  - path: "src/bin/vanilla.ts"
  - path: "scripts/sync-skill.ts"
ack:
  D-03: a3cea704f79da9d1
  R-01: 32a6de5baf21b529
  S-01: 753fb6b9c904e40e
  S-02: d4906944594da05c
  "src/cordis/index.ts": 1efc055a092c0f67
  "src/core/build/index.ts": d057de44b2f5f039
  "src/core/guard/index.ts": d6e84a1e183c7d27
---
# S-03 · Core-Shell 1A CLI, Build Pipeline, Guard & Playground Contract

> Crystallized normative specification from Wayfinder Ticket 04 (`phase: stone`, zero open holes; completes the Demo v0 spec triad alongside `S-01` and `S-02`). Governs CLI commands, exit codes, JSON envelopes, Core-Shell 1A Fiber lifecycle, Astro 7 build/dev wiring, the Single-File Guard, Playground dual-route isolation, and progressive-disclosure cold-pool skill boundaries; `lattice` anchors: `src/{cordis,bin,core/{guard,build,workspace},renderer/astro}` and `scripts/sync-skill.ts`.

## CLI Command Surface, Exit Codes & Agent-Native Output

- The CLI SHALL expose 7 non-interactive subcommands with all flags declared strictly via `@cordisjs/cli` `.option(...)` chains (`R-01`):
  - `build <entry> [--alt <file>] [-o <out.html>] [--theme <name|path>] [--template <name>] [--lang zh|en] [--toc|--no-toc] [--config <path>] [--keep-failed <path>] [--json] [-v|--verbose]`: compiles one `<entry>` (and optional `--alt`) to `<entry-dir>/<entry-stem>.html` by default; passing `-o -` SHALL fail with exit code `2` so Single-File Guard directory checks are never bypassed.
  - `check <entry> [--alt <file>] [--theme <name|path>] [--template <name>] [--config <path>] [--json] [-v|--verbose]`: runs full non-Astro preflight (`ReportConfig`, Frontmatter, `AssetResolver`, `DESIGN.md` token compilation, `S-01` closed-catalog Safe MDX gate, `S-02` media/SVG static scan and byte limits, and `--alt` consistency) without booting Astro.
  - `catalog [--prompt | --json-schema] [--primitive <Name>]`: writes derived prompt cards or Draft 2020-12 JSON Schema to stdout per `S-01` (`--prompt` default, mutually exclusive format flags).
  - `dev [entry] [--alt <file>] [--port <n>] [--theme <name|path>] [--template <name>] [--open] [--no-playground]`: starts programmatic Astro 7 `dev()`; when `[entry]` is omitted, loads the built-in Kitchen-Sink showcase covering all 7 primitives, GFM table, code block, L3 `<details>`, and sample SVG.
  - `init [dir] [--template brief|research] [--lang zh|en] [--force]`: scaffolds one minimal valid sample report plus optional `.lion-report/config.json` (no `init asset` sub-generator in Demo v0; existing target files without `--force` fail with exit code `2`).
  - `assets [themes|templates|components] [--json]` (plus alias `themes` -> `assets themes`): lists resolved assets across the 5-level `AssetResolver` (`S-02`) with winning tier and path.
  - `clean [--cache] [--json]`: removes leftover `os.tmpdir()/lion-report-job-*` build workspaces and optional caches only, never deleting user Markdown sources or delivered `.html` outputs.
- Exit codes SHALL map deterministically to 4 tiers: `0` success; `1` domain validation or gate failure (Frontmatter, Safe MDX gate, media/SVG safety or byte limit, Single-File Guard); `2` CLI usage, `CliSyntaxError`, invalid config, `-o -`, existing `init` target without `--force`, or missing input/asset; `3` unexpected I/O, OS, or Astro runtime failure.
- Default text mode SHALL emit 1 summary line on success and structured errors (`[FAIL] <code> | <file:line>: <fact>` plus `↳ 修复: <hint>`) capped at `<= 2048` bytes unless `-v|--verbose` is set; `--json` SHALL emit `{ ok: boolean, command: string, exitCode: 0|1|2|3, summary: string, output?: { path?, bytes?, lang?, theme?, template? }, diagnostics: Array<{ severity: "error"|"warning", code: string, message: string, file?: string, line?: number, column?: number, hint?: string }>, metrics?: { durationMs: number } }`.

## Core-Shell 1A Fiber Lifecycle & Vanilla Escape Hatch

- `src/core/` MUST stay 100% pure Vanilla TypeScript with zero `cordis` imports, exporting plain-data functions (`checkReport`, `buildReport`, `startDevServer`, `resolveAssets`, `formatCatalogPrompt`, `exportCatalogJsonSchema`, `guardSingleFile`).
- `src/cordis/` SHALL register only a thin `report` service tracking plugin-contributed themes, templates, and components via `ctx.effect(acquire -> disposer)` pairs so `fiber.dispose()` unregisters them cleanly; service property wrappers MUST NOT be compared via `===` or `instanceof` (`R-01`).
- Both programmatic callers and `src/bin/cli.ts` SHALL execute via `await cli.execute(new Input.Argv(argv))` wrapped in `try { ... } finally { await ctx.fiber.dispose() }` (never `ctx.start()/stop()`, never `fiber.state` checks, and never `executeArgv()`), catching `instanceof CliSyntaxError` as exit code `2`.
- `src/bin/vanilla.ts` SHALL expose a zero-Cordis escape hatch (~40-60 lines) driving `build`, `check`, and `catalog` directly over `src/core/` with identical `0/1/2/3` exit codes.

## Astro 7 Build Pipeline, Media Rewrite & Workspace Isolation

- Programmatic `build()` and `dev()` (`astro@7.4.14` + `@astrojs/mdx@8.1.6` under Node 24) SHALL target the read-only internal host (`src/renderer/astro/`) with `output: 'static'`, `integrations: [mdx()]`, `build.inlineStylesheets: 'always'`, zero `client:*` islands, and no `public/` directory (`R-01`).
- Every `build` call SHALL allocate `os.tmpdir()/lion-report-job-<pid>-<rand>/` for `outDir` and cache and delete it inside `finally`, leaving zero `.astro/` or `dist/` residue in the user's working directory.
- `build` MUST run fail-fast preflight before booting Astro: `ReportConfig` + Frontmatter -> `AssetResolver` + `DESIGN.md` token compile -> `S-01` Safe MDX hard gate + `S-02` media preflight -> Astro `build()` -> Single-File Guard -> atomic write.
- `virtual-mdx-plugin` SHALL resolve `virtual:external-doc/primary.mdx` (and `virtual:external-doc/alt.mdx` for `--alt`) to real absolute paths in `resolveId`, and its `load()` hook SHALL rewrite both Markdown `![alt](path)` and `<Figure src="path" ... />` through the unified `S-02` media validator/SVG scanner into `<img src="data:...">` JSX with shared `maxImageBytes` and `maxTotalImageBytes` accounting.
- Once Single-File Guard passes, `build` SHALL write output atomically via a same-directory temp file plus `fs.rename` (falling back to `copyFile` + `unlink` on cross-device `EXDEV`).

## Single-File Guard Contract

- Before writing the target `.html`, `guardSingleFile(outDir)` SHALL enforce 5 hard assertions:
  1. Recursive `outDir` inventory equals **exact count 1 file**: `index.html` (zero companion `.js`, `.css`, image, font, or sourcemap files).
  2. Zero external resource fetches: no `<script src>`, no `<link rel="stylesheet|preload|modulepreload|icon" href>`, no `src="http(s)://..."` / `src="//..."` / `src="/..."`, and no CSS `@import` or `url(http...)` (prose `<a href="https://...">` links remain valid).
  3. Zero framework islands or module scripts: no `<astro-island`, no `<script type="module"`, and no `data-astro-` hydration attributes.
  4. Inline token style and controlled script budget: at least one inline `<style>` defining `--color-background`, and every `<script>` carries `data-lr-script="theme-toggle"` or `data-lr-script="lang-toggle"` (at most 2 inline scripts).
  5. Media and shell purity: every `<img>` `src` begins with `data:image/`, and zero `<iframe>` or `data-lr-playground` nodes appear.
- Any Guard violation SHALL abort with exit code `1` (`single-file-guard-failed`), report all failing assertions, and leave the target `.html` untouched (saving the failed artifact only when `--keep-failed <path>` is passed).

## Playground Dual-Route Isolation & Static State Switching

- In `dev`, `/` SHALL serve the pure isomorphic report surface identical to `build` (zero injected chrome), watching entry `.md`/`.mdx`, local `--theme DESIGN.md`, and `.lion-report/{themes,components,templates}/` for live reload.
- Unless `--no-playground` is set, a dev-only Vite middleware/plugin (physically absent from `build()`) SHALL mount `/__playground` as a pure Vanilla HTML/CSS/JS shell hosting `<iframe src="/">` with controls for `theme`, `template`, `lang`, light/dark mode, viewport presets (`390px` / `768px` / `1280px`), collapsible active-catalog drawer, and live gate diagnostics.
- Because Astro runs in `output: 'static'`, Playground state switches MUST NOT read runtime `Astro.url.searchParams` inside `.astro` pages; `POST /__playground/api/state` SHALL mutate in-memory `DevSessionState`, invalidate `virtual:report-context`, and reload the `/` `iframe`.

## Progressive-Disclosure Cold-Pool Skill & Asset Authoring Loop

- Post-Demo v0 acceptance SHALL ship a single cold-pool skill directory `~/.agents/packages/lion-report/` (0 resident tokens) split by progressive disclosure:
  - Default `SKILL.md` (~60-80 lines) serves **production mode**: Frontmatter protocol, 3-line `.md`/`.mdx` rules, `check`/`build`/`catalog`/`assets` commands, an auto-synced `<!-- catalog:begin -->...<!-- catalog:end -->` 7-primitive cheat card maintained by `pnpm sync:skill` (plus `lion-report catalog --prompt` when custom components exist), and a concise pointer to `lion-report dev` Playground and `./references/asset-authoring.md`.
  - On-demand `./references/asset-authoring.md` serves **Playground & constrained Web Dev asset design** (Astro `.astro` + Vanilla CSS + `DESIGN.md` + `.strict()` Zod), routing assets by tier (`Tier 2` `.lion-report/` project default, `Tier 3` `~/.config/lion-report/` user reuse, `Tier 5` `assets/` built-ins with `pnpm sync:skill`) and referencing cold-pool `astro`, `modern-web-guidance`, and `lion-design` (Path B) by pointer only.
- Authored themes, templates, and components MUST pass a 3-stage acceptance loop before delivery: (1) static spec gate (`manifest.json` `.strict()` Zod; `@google/design.md lint` 0-error/0-warn for themes; `defineReportPrimitive` with zero `client:*`, zero `src/core/*` relative imports, and 12-key tokens + `color-mix()` for components), (2) build purity gate (`lion-report check` + `lion-report build` passing Single-File Guard), and (3) visual gate (`lion-report dev` `/__playground` across `390/768/1280px` + light/dark or `/`, plus optional external 0-token `impeccable detect <out.html>`).
