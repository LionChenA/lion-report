# lion-report

Compile plain Markdown and controlled MDX into deterministic, 100% self-contained, offline-openable single-file HTML reports.

> 中文路线图与开源架构规划见 [docs/ROADMAP.md](docs/ROADMAP.md)，决策与规格图谱见 [docs/README.md](docs/README.md)。

## 5-Minute Quick Start (`npx`)

Requirements: **Node.js >= 24.0.0**.

```bash
# 1. Scaffold a sample report, Master Guide, and project config
npx lion-report init

# 2. Validate frontmatter, Safe MDX AST, and local media before building
npx lion-report check report.mdx

# 3. Compile a self-contained single-file HTML report
npx lion-report build report.mdx -o report.html

# 4. Preview with Vite 8 zero-reload CSS HMR and Dev Workbench
npx lion-report dev report.mdx

# 5. Inspect built-in L4 primitives or resolved project assets
npx lion-report catalog --prompt
npx lion-report assets
```

Dual-file bilingual builds merge two language entries with `--alt`:

```bash
npx lion-report build report.en.mdx --alt report.zh.mdx --template research --theme editorial -o report.html
```

Programmatic & toolchain subpath exports:
- `lion-report`: pure Vanilla TypeScript compiler, `checkReport`, `buildReport`, `guardSingleFile`, L4 catalog, and 4-tier `AssetResolver`
- `lion-report/vite`: Vite 8 plugin (`lionReport`, `createLionReportVitePlugin`, `startDevServer`) with `< 5 ms` zero-reload `lr:css-update` HMR
- `lion-report/cordis`: Cordis 4 `ReportService`, `CordisPluginHost`, and built-in compiler/CLI plugins

## Three-Kind Pure-Data Asset Model

All built-in and shareable assets follow a strict declarative composition model with fixed-filename allowlists and **zero build-time code** (`.js`/`.ts` files inside shared asset directories are rejected):

1. **Theme** (`assets/themes/<name>/` or `.lion-report/themes/<name>/`): `DESIGN.md` semantic color/typography/spacing/radius tokens + optional `theme.css` overrides + `manifest.json`.
2. **Component** (`assets/components/<Name>/` or `.lion-report/components/<Name>/`): atomic Light DOM `<lr-*>` block/inline primitive (`template.liquid` + Draft 2020-12 `schema.json` + optional `style.css` scoped via Lightning CSS + `manifest.json` in `0.1`).
3. **Template** (`assets/templates/<name>/` or `.lion-report/templates/<name>/`): document skeleton (`layout.liquid` + `style.css` + optional `print.css` and `starter.mdx` + `manifest.json`), declaring `requires.components` and optional `defaultTheme`.

Built-in L4 primitives: `Callout`, `KpiGrid`, `Compare`, `Timeline`, `Decision`, `Figure`, `Badge`.

## Mandatory Offline `<meta>` CSP Guarantee

Every generated HTML report is designed to open safely over `file://` with zero network access:

- All CSS, local images (`data:image/*` base64), and on-demand fonts are inlined into a single `.html` file.
- A mandatory `<meta http-equiv="Content-Security-Policy">` locks down runtime execution:
  - `default-src 'none'; connect-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; script-src <'none' | 'sha256-...'>; base-uri 'none'; form-action 'none'; object-src 'none';`
- Only pre-bundled, SHA-256-hashed L1 behaviors (`theme-toggle`, `lang-toggle`, `copy-code`, `tabs`, `sort-table`) run on page; inline event handlers (`on*`), arbitrary MDX JavaScript (`import`/`export`/expressions), CSS `@import`, and external asset URLs are rejected at build time.
- Safe navigation links (`https:`, `http:`, `mailto:`, `file:`, relative paths, `#anchors`, and desktop protocols such as `vscode:` and `obsidian:`) remain clickable, while `javascript:`, `vbscript:`, and `data:` links are blocked.

## Two-Species Extension Architecture

`lion-report` separates styling/layout customization from build-time capabilities:

1. **Shareable Pure-Data Assets**: versioned themes, components, and templates distributed via `registry.json` (`0.1`) and installed/updated/ejected into `.lion-report/` with `lock.json` integrity tracking (`synced` / `customized` / `local`).
2. **Cordis Capability Plugins**: explicit project-configured plugins (`config.plugins[]`) pinned in `package.json` attaching only to 5 standard-format slots (`codeBlock`, static `math`/syntax, `assetPack`/`staticComponent`, `styleOptimizer`/`mediaOptimizer`, CLI `command`). All plugin output passes the Single-File Guard and CSP unconditionally. First-party Demo `0.1` visualization plugins (`@lion-report/plugin-vega`, `@lion-report/plugin-graphviz`) live under `packages/*`.

## Development Status

Milestones `M0`–`M2` (pure Vanilla single-file compiler, isomorphic `manifest 0.1` assets, `<meta>` CSP Single-File Guard, Cordis 4 `CordisPluginHost`, Vite 8 + Lightning CSS toolchain, and `S-01..S-03` re-anchoring) are complete; `M3` (`registry.json` distribution, `@lion-report/plugin-{vega,graphviz}`, and in-repo skill packaging) is active next. Track progress in [docs/issues/I-02-oss-v01-implementation-plan.md](docs/issues/I-02-oss-v01-implementation-plan.md) and [docs/ROADMAP.md](docs/ROADMAP.md).

## License

[MIT](LICENSE)
