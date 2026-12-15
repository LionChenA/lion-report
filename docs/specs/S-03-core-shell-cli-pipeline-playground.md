---
reactor: true
id: S-03
kind: spec
phase: lattice
depends_on: [D-03, D-05, R-01, R-02, S-01, S-02]
anchors:
  - path: "src/core/index.ts"
    co_change: true
  - path: "src/core/guard/index.ts"
  - path: "src/core/build/index.ts"
    co_change: true
  - path: "src/core/render/compile-report.ts"
  - path: "src/core/showcase/index.ts"
    co_change: true
  - path: "src/core/workspace/index.ts"
  - path: "src/vite/index.ts"
    co_change: true
  - path: "src/cordis/index.ts"
    co_change: true
  - path: "src/cordis/plugin-host.ts"
  - path: "src/bin/cli.ts"
  - path: "src/bin/vanilla.ts"
  - path: "scripts/verify-hygiene.ts"
  - path: "scripts/sync-skill.ts"
ack:
  D-03: aeed6a1f126c4c9d
  R-01: 32a6de5baf21b529
  S-01: 753fb6b9c904e40e
  S-02: d4906944594da05c
  "src/core/build/index.ts": d6a939adf7aa615a
  "src/core/index.ts": 34324584432bc0c2
  "src/core/showcase/index.ts": 38218c28226bd7d4
---
# S-03 · Core-Shell 1A CLI, Single-File Compiler, Guard, Cordis Host & Vite 8 Workbench Contract

> Normative specification governing CLI commands, exit codes, JSON envelopes, `"Everything is a Plugin"` Cordis 4 `PluginHost` lifecycle, the pure Vanilla single-file HTML compiler & `<meta>` CSP `guardSingleFile`, the Vite 8 `lion-report/vite` HMR dev server & Shadow DOM `<lr-dev-workbench>`, Schema-generated Master Guide live sync, and the per-plugin physical storage ledger; `lattice` anchors: `src/{core,vite,cordis,bin}` and `scripts/{verify-hygiene,sync-skill}.ts`.

## CLI Command Surface, Exit Codes & Localized Agent-Native Output

- The CLI SHALL expose 7 non-interactive subcommands with all flags declared strictly via `@cordisjs/cli` `.option(...)` chains (`R-01`) and published package subpath exports `"."`, `"./vite"`, `"./cordis"`, and `"./package.json"`:
  - `build <entry> [--alt <file>] [-o <out.html>] [--theme <name|path>] [--template <name>] [--lang <bcp47>] [--ui-lang <bcp47>] [--ignore-engines] [--toc|--no-toc] [--config <path>] [--keep-failed <path>] [--json] [-v|--verbose]`: compiles `<entry>` (and optional `--alt`) to `<entry-dir>/<entry-stem>.html` by default; `-o -` exits `2` (`invalid-output-path`).
  - `check <entry> [--alt <file>] [--theme <name|path>] [--template <name>] [--lang <bcp47>] [--ui-lang <bcp47>] [--ignore-engines] [--config <path>] [--json] [-v|--verbose]`: runs full preflight (`ReportConfig`, Cordis plugin sync, Frontmatter, 4-tier `AssetResolver`, `DESIGN.md` tokens, `S-01` Safe MDX gate, `S-02` media/SVG scan, `--alt` consistency) without emitting HTML.
  - `catalog [--prompt | --json-schema] [--primitive <Name>] [--config <path>] [--ui-lang <bcp47>] [--ignore-engines]`: prints derived L4 prompt cards or Draft 2020-12 JSON Schema across built-in, Tier-2 `.lion-report/`, and Tier-3 Cordis plugin primitives.
  - `dev [entry] [--alt <file>] [--port <n>] [--theme <name|path>] [--template <name>] [--lang <bcp47>] [--ui-lang <bcp47>] [--ignore-engines] [--config <path>] [--open] [--no-playground]`: starts the Vite 8 HMR preview server on `/`; omitting `[entry]` boots directly into the bilingual Master Guide, while `--no-playground` omits `<lr-dev-workbench>`.
  - `init [dir] [--template brief|research] [--lang <bcp47>] [--ui-lang <bcp47>] [--force] [--json]`: scaffolds `report.mdx`, `.lion-report/config.json`, and `.lion-report/{guide.zh.mdx,guide.en.mdx,showcase.svg}` (`init-target-exists` exit `2` without `--force`).
  - `assets [themes|templates|components] [--config <path>] [--ui-lang <bcp47>] [--ignore-engines] [--json]` (plus alias `themes`): lists resolved assets across the 4-tier `AssetResolver` (`tier`, `ownershipState`, `integrity`, `dirPath`).
  - `clean [--cache] [--ui-lang <bcp47>] [--json]`: removes leftover `os.tmpdir()/lion-report-job-*` workspaces (and `lion-report-cache-*` when `--cache` is passed) without touching user files.
- Exit codes SHALL map deterministically to 4 tiers: `0` success; `1` domain/security gate failure (Frontmatter, Safe MDX gate, Liquid/CSS safety, media/SVG safety or budget, Single-File Guard); `2` CLI usage, `CliSyntaxError`, invalid config, `engine-version-mismatch`, `plugin-not-found`, `plugin-config-invalid`, `-o -`, or missing input/asset; `3` unexpected I/O or runtime failure.
- Default text mode SHALL pre-resolve `uiLang` before config/plugin execution, emitting 1 summary line on success and `[FAIL] <code> | <location>: <message>` plus localized `↳ <Fix|修复>: <hint>` (`<= 2048` UTF-8 bytes unless `-v`); `--json` emits invariant English `{ ok, command, exitCode, summary, output?, diagnostics, metrics: { durationMs } }`.

## Core-Shell 1A, Cordis 4 `PluginHost` & Vanilla Escape Hatch

- `src/core/` MUST stay 100% pure Vanilla TypeScript with zero `cordis` imports, while `src/bin/vanilla.ts` exposes a zero-Cordis CLI entrypoint over `build`, `check`, and `catalog` with identical `0/1/2/3` exit codes.
- `CordisPluginHost` (`src/cordis/plugin-host.ts`) mounts built-in capabilities (`builtinAssetsPlugin` at Tier 4, `builtinShikiPlugin`, `builtinKatexPlugin`, `cliCommandsPlugin`, and dev-only `devWorkbenchPlugin`) alongside external `config.plugins[]` (`mod.default ?? mod`) uniformly via `ctx.use()` and `ctx.effect(acquire -> disposer)`.
- All Fiber mounts, `fiber.update()` config mutations, and `fiber.dispose()` teardowns execute inside `ReportService.batch(fn)`, coalescing multi-hook updates into at most one `onDidChange` emission and mapping Zod 4 `StandardSchemaV1` `ValidationError` failures to `plugin-config-invalid` (`exitCode: 2`).

## Pure Vanilla Single-File Compiler, `<meta>` CSP & `guardSingleFile`

- `compileCheckedReportToHtml()` compiles MDAST directly through locked `LiquidJS` templates, Light DOM `<lr-*>` component hosts, lazy 25-lang pure-JS Shiki, on-demand 20-`woff2` KaTeX, `lightningcss` scoping/minification, and on-demand CSP-hashed L1 behavior IIFEs (`theme-toggle`, `lang-toggle`, `copy-code`, `tabs`, `sort-table`, pre-bundled via in-memory `vite.build`).
- Every build stages `index.html` inside `os.tmpdir()/lion-report-job-<pid>-<rand>/out/` (cleaned in `finally`) and runs `guardSingleFile(outDir)` over `parse5` + `lightningcss`, enforcing: (1) exact 1 file (`index.html`), (2) mandatory `<head>` `<meta http-equiv="Content-Security-Policy">` locking `default-src 'none'; connect-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; script-src <'none' | exact 'sha256-...'>; base-uri 'none'; form-action 'none'; object-src 'none';`, (3) zero external fetches, `@import`, disallowed `url(...)`, `on*` attributes, `<script type="module">`, `<foreignObject>`, or `<lr-dev-workbench>`, (4) `--color-background` token presence and `<= 5` deduplicated `data-lr-behavior-script` tags, and (5) atomic rename delivery (`single-file-guard-failed` exit `1` on any violation).

## Vite 8 `lion-report/vite` Dev Server, Zero-Reload CSS HMR & Workbench

- `lion-report/vite` (`createLionReportVitePlugin` / `lionReport` / `startDevServer`) wraps Vite 8 `createServer` (`appType: "custom"`), resolving `/@lr/workbench-client` via `resolveId` to its real on-disk module path with `PACKAGE_ROOT` and `projectRoot` in `server.fs.allow` so Vite's Oxc pipeline strips TypeScript and injects `import.meta.hot` cleanly from any working directory.
- Dev HTTP responses widen `<meta>` CSP (`connect-src 'self' ws: wss:; script-src 'self' 'unsafe-inline'`) solely inside `transformIndexHtml` and mount Shadow DOM `<lr-dev-workbench>` exposing `Product <-> Master Guide`, `theme`, `template`, `lang`, color scheme, active L4 catalog cards, and live Gate/Guard diagnostics over Vite WebSocket events (`lr:snapshot`, `lr:css-update`, `lr:patch-state`).
- When non-CSS document structure is unchanged (such as theme/token edits), the server updates `currentPureHtml` in memory (preventing stale `F5` reloads) and pushes `lr:css-update` for `< 5 ms` zero-reload `<style data-lr-styles>` and `<meta name="lion-report-assets">` swaps; body/template/mode changes push `lr:snapshot` + `full-reload`, local `.ts`/`.mjs` Cordis plugins hot-reload via `server.ssrLoadModule()`, Master Guide files sync automatically without self-trigger loops, and initial/live Gate failures serve a recoverable diagnostic HTML shell (while missing `entryPath` `ENOENT` exits `2`).

## Per-Plugin Physical Storage Ledger & Skill Sync

- `scripts/verify-hygiene.ts` audits the production dependency graph (`pnpm list --prod --depth Infinity --json`) deduplicated by `(dev, ino)` with 4 KiB physical block accounting and exact `PSS` conservation across `lion-report:{kernel,builtin-shiki,builtin-katex,builtin-assets,vite-toolchain}`: banning direct root `postcss` and transitive `postcss` outside `lion-report:vite-toolchain`, enforcing `0` unclaimed `dist/` files, and restricting `.node` N-API binaries strictly to the regex-allowlisted Vite/Rolldown/Lightning CSS packages inside `lion-report:vite-toolchain`.
- `scripts/sync-skill.ts` (`pnpm sync:skill [--check]`) keeps `<!-- catalog:begin -->...<!-- catalog:end -->` synchronized idempotently with the built-in L4 catalog.
