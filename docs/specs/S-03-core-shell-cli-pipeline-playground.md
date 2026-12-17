---
reactor: true
kind: spec
phase: lattice
---
# S-03 · Core-Shell 1A CLI, Single-File Compiler, Guard, Cordis Host & Vite 8 Workbench Contract

> Normative specification governing CLI commands, exit codes, JSON envelopes, `"Everything is a Plugin"` Cordis 4 `PluginHost` lifecycle, the pure Vanilla single-file HTML compiler & `<meta>` CSP `guardSingleFile`, the Vite 8 `lion-report/vite` HMR dev server & Shadow DOM `<lr-dev-workbench>`, on-demand Master Guide preview, and the per-plugin physical storage ledger (`lattice` anchors: `src/{core,vite,cordis,bin}` and `scripts/verify-hygiene.ts`). ^s03f10
> Upstream basis: [basis:: [[D-03-core-shell-runtime-and-governance#^d03f10]]] · [basis:: [[D-05-oss-asset-model-trust-and-hermetic-project#^d05f10]]] · [basis:: [[R-01-node24-empirical-probe#^r01f10]]] · [basis:: [[R-02-vanilla-pipeline-probe#^r02f10]]] · [basis:: [[S-01-l4-catalog-and-safe-mdx-gate#^s01f10]]] · [basis:: [[S-02-l1-themes-templates-bilingual-assets#^s02f10]]]

## CLI Command Surface, Exit Codes & Localized Agent-Native Output

- The CLI SHALL expose 7 non-interactive subcommands (`build`, `check`, `catalog`, `dev`, `init`, `assets`/`themes`, `clean`) with flags declared strictly via `@cordisjs/cli` `.option(...)` chains (`R-01`) under published subpath exports `"."`, `"./vite"`, `"./cordis"`, and `"./package.json"` [anchors:: [src/bin/cli.ts](src/bin/cli.ts)] ^s03a01
  - `build <entry> [--alt <file>] [-o <out.html>] [--theme <name|path>] [--template <name>] [--lang <bcp47>] [--ui-lang <bcp47>] [--ignore-engines] [--toc|--no-toc] [--config <path>] [--keep-failed <path>] [--json] [-v|--verbose]`: compiles `<entry>` (and optional `--alt`) to `<entry-dir>/<entry-stem>.html` by default; `-o -` exits `2` (`invalid-output-path`).
  - `check <entry> [--alt <file>] [--theme <name|path>] [--template <name>] [--lang <bcp47>] [--ui-lang <bcp47>] [--ignore-engines] [--config <path>] [--json] [-v|--verbose]`: runs full preflight (`ReportConfig`, Cordis plugin sync, Frontmatter, 4-tier `AssetResolver`, `DESIGN.md` tokens, `S-01` Safe MDX gate, `S-02` media/SVG scan, `--alt` consistency) without emitting HTML.
  - `catalog [--prompt | --json-schema] [--primitive <Name>] [--config <path>] [--ui-lang <bcp47>] [--ignore-engines]`: prints derived L4 prompt cards or Draft 2020-12 JSON Schema across built-in, Tier-2 `.lion-report/`, and Tier-3 Cordis plugin primitives.
  - `dev [entry] [--alt <file>] [--port <n>] [--theme <name|path>] [--template <name>] [--lang <bcp47>] [--ui-lang <bcp47>] [--ignore-engines] [--config <path>] [--open] [--no-playground]`: starts the Vite 8 HMR preview server on `/`; omitting `[entry]` boots directly into the bilingual Master Guide, while `--no-playground` omits `<lr-dev-workbench>`.
  - `init [dir] [--template <name>] [--lang <bcp47>] [--ui-lang <bcp47>] [--force] [--json]`: scaffolds `report.mdx` (using localized Chinese sample MDX for Tier-4 built-in templates under `zh*` and the resolved template's `starter.mdx` with rewritten `lang:` otherwise; empty `--template` -> `invalid-option` exit `2`, unknown template -> `asset-not-found` exit `2`, existing target without `--force` -> `init-target-exists` exit `2`) and `.lion-report/config.json`, while `assets [themes|templates|components]` (`invalid-asset-kind` exit `2`) / `themes` lists 4-tier resolved assets and `clean [--cache]` purges leftover `os.tmpdir()` job workspaces [anchors:: [src/core/workspace/index.ts](src/core/workspace/index.ts)] ^s03a02

- Exit codes SHALL map deterministically to 4 tiers: `0` success; `1` domain/security gate failure (Frontmatter, Safe MDX gate, Liquid/CSS safety, media/SVG safety or budget, Single-File Guard); `2` CLI usage, `CliSyntaxError`, invalid config, `engine-version-mismatch`, `plugin-not-found`, `plugin-config-invalid`, `-o -`, or missing input/asset; `3` unexpected I/O or runtime failure.
- Default text mode SHALL pre-resolve `uiLang` before config/plugin execution, emitting 1 summary line on success and `[FAIL] <code> | <location>: <message>` plus localized `↳ <Fix|修复>: <hint>` (`<= 2048` UTF-8 bytes unless `-v`); `--json` emits invariant English `{ ok, command, exitCode, summary, output?, diagnostics, metrics: { durationMs } }`.

## Core-Shell 1A, Cordis 4 `PluginHost` & Vanilla Escape Hatch

- `src/core/` MUST stay 100% pure Vanilla TypeScript with zero `cordis` imports and export the core compiler, guard, catalog, config, and asset APIs at `"."` [anchors:: [src/core/index.ts](src/core/index.ts)] ^s03a03
- `src/bin/vanilla.ts` exposes a zero-Cordis CLI entrypoint over `build`, `check`, and `catalog` with identical `0/1/2/3` exit codes [anchors:: [src/bin/vanilla.ts](src/bin/vanilla.ts)] ^s03a04
- `lion-report/cordis` exports `ReportService`, `CordisPluginHost`, and built-in compiler/CLI plugins (`builtinAssetsPlugin` at Tier 4, `builtinShikiPlugin`, `builtinKatexPlugin`, `cliCommandsPlugin`) [anchors:: [src/cordis/index.ts](src/cordis/index.ts)] ^s03a05
- `CordisPluginHost` mounts built-ins and external `config.plugins[]` (`mod.default ?? mod`) uniformly via `ctx.use()` and `ctx.effect(acquire -> disposer)`, coalescing `ReportService.batch(fn)` mutations into at most one `onDidChange` emission and mapping Zod 4 `StandardSchemaV1` `ValidationError` failures to `plugin-config-invalid` (`exitCode: 2`) [anchors:: [src/cordis/plugin-host.ts](src/cordis/plugin-host.ts)] ^s03a06

## Pure Vanilla Single-File Compiler, `<meta>` CSP & `guardSingleFile`

- `compileCheckedReportToHtml()` compiles MDAST directly through locked `LiquidJS` templates, Light DOM `<lr-*>` component hosts, lazy 25-lang pure-JS Shiki, on-demand 20-`woff2` KaTeX, `lightningcss` scoping/minification, and on-demand CSP-hashed L1 behavior IIFEs (`theme-toggle`, `lang-toggle`, `copy-code`, `tabs`, `sort-table`, pre-bundled via in-memory `vite.build`) [anchors:: [src/core/render/compile-report.ts](src/core/render/compile-report.ts)] ^s03a07
- `buildReport()` stages `index.html` inside `os.tmpdir()/lion-report-job-<pid>-<rand>/out/` (cleaned in `finally`), invokes `guardSingleFile(outDir)`, and performs atomic rename delivery [anchors:: [src/core/build/index.ts](src/core/build/index.ts)] ^s03a08
- `guardSingleFile(outDir)` validates the staged directory over `parse5` + `lightningcss`, enforcing exact 1 `index.html`, mandatory `<meta http-equiv="Content-Security-Policy">` (`default-src 'none'; connect-src 'none'`), zero external fetches/`@import`/disallowed `url(...)`/`on*`/`<script type="module">`/`<foreignObject>`/`<lr-dev-workbench>`, `--color-background` token presence, and `<= 5` deduplicated `data-lr-behavior-script` tags (`single-file-guard-failed` exit `1`) [anchors:: [src/core/guard/index.ts](src/core/guard/index.ts)] ^s03a09

## Vite 8 `lion-report/vite` Dev Server, Zero-Reload CSS HMR & Workbench

- `src/core/showcase/` synthesizes and materializes bilingual Master Guide bundles (`guide.zh.mdx`, `guide.en.mdx`, `showcase.svg`) from the active 3-tier L4 component catalog (`Tier 2 > Tier 3 > Tier 4`) and resolved themes/templates [anchors:: [src/core/showcase/index.ts](src/core/showcase/index.ts)] ^s03a10
- `lion-report/vite` (`createLionReportVitePlugin` / `lionReport` / `startDevServer`) wraps Vite 8 `createServer` (`appType: "custom"`), resolving `/@lr/workbench-client` from its sibling module via Vite's Oxc pipeline, materializing `dev`-mode Master Guide previews inside `os.tmpdir()` (zero writes to project `.lion-report/`), widening CSP solely in dev `transformIndexHtml`, mounting Shadow DOM `<lr-dev-workbench>`, pushing `< 5 ms` zero-reload `lr:css-update` theme swaps while keeping `currentPureHtml` synced, hot-reloading local `.ts` Cordis plugins via `server.ssrLoadModule()`, and serving recoverable diagnostic HTML on live gate errors (missing `entryPath` `ENOENT` exits `2`) [anchors:: [src/vite/index.ts](src/vite/index.ts)] ^s03a11

## Per-Plugin Physical Storage Ledger

- `scripts/verify-hygiene.ts` requires an existing compiled `dist/` directory (rebuilt beforehand by `pnpm verify:hygiene` / `pnpm build:pkg`, throwing explicitly if `dist/` is missing) and audits the production dependency graph (`pnpm list --prod --depth Infinity --json`) deduplicated by `(dev, ino)` with 4 KiB physical block accounting and exact `PSS` conservation across `lion-report:{kernel,builtin-shiki,builtin-katex,builtin-assets,vite-toolchain}`, banning root/non-toolchain `postcss`, `0` unclaimed `dist/` files, and restricting `.node` binaries strictly to allowlisted `vite-toolchain` packages [anchors:: [scripts/verify-hygiene.ts](scripts/verify-hygiene.ts)] ^s03a12
