<div align="center">

# lion-report

**Compile plain Markdown and controlled MDX into deterministic, 100% self-contained, offline-openable single-file HTML reports.**

`Node >= 24` · `v0.1.0` · `MIT License` · `Pure Vanilla Core` · `Mandatory <meta> CSP`

[Quick Start](#5-minute-quick-start-npx) · [Preview](#what-it-produces) · [Asset Model](#three-kind-pure-data-asset-model) · [Plugins](#official-visualization-plugins) · [Agent Skill](#agent-skill-bundled) · [Docs](docs/README.md)

</div>

> 中文路线图与开源架构规划见 [docs/ROADMAP.md](docs/ROADMAP.md)，决策与规格图谱见 [docs/README.md](docs/README.md)。

## What It Produces

One `.html` file with zero external network calls, automatic light/dark mode, bilingual EN/ZH toggle, syntax highlighting, KaTeX math, static Vega-Lite / Graphviz SVGs, and print-ready CSS—locked down by a mandatory `<meta http-equiv="Content-Security-Policy">`.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-preview-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme-preview-light.svg">
  <img alt="lion-report single-file HTML report preview" src="docs/assets/readme-preview-light.svg" width="100%">
</picture>

**Before (MDX)** → **After (Deterministic Single-File HTML)**:

````mdx
---
title: "Q4 Architecture Review"
template: "research"
theme: "editorial"
---

<KpiGrid
  columns={3}
  items={[
    { label: "Kernel PSS", value: "22.5 MiB", delta: "<= 25 MiB budget", tone: "success" },
    { label: "Native Binaries", value: "0", delta: "pure JS kernel", tone: "success" },
    { label: "Network Requests", value: "0", delta: "100% file:// offline", tone: "neutral" }
  ]}
/>

<Callout tone="info" title="Deterministic Output">
  Identical input produces byte-identical SHA-256 HTML across runs.
</Callout>
````

## 5-Minute Quick Start (`npx`)

Requirements: **Node.js >= 24.0.0**.

```bash
# 1. Scaffold a sample report and .lion-report/config.json
npx lion-report init

# 2. Validate frontmatter, Safe MDX AST, plugins, and local media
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

## Key Capabilities

| Capability | Design & Guarantee |
| :--- | :--- |
| **Pure Vanilla Compiler** | Zero framework runtime, zero `node_modules` needed to open output; byte-identical SHA-256 builds |
| **Safe MDX + 4-Point LiquidJS** | Rejects arbitrary JSX/JS (`import`/`export`/expressions); enforces Draft 2020-12 `schema.json` props |
| **Mandatory `<meta>` CSP** | `default-src 'none'; connect-src 'none'; img-src data:; font-src data:;` + SHA-256 hashed L1 behaviors |
| **3-Kind Pure-Data Assets** | Declarative `Theme`, `Component`, and `Template` assets with `registry.json` (`0.1`) & `lock.json` |
| **Cordis 4 Plugin Host** | Explicit `config.plugins[]` on 5 standard slots; official `@lion-report/plugin-{vega,graphviz}` |
| **Vite 8 + Lightning CSS** | `< 5 ms` zero-reload CSS HMR (`lr:css-update`), Shadow DOM `<lr-dev-workbench>`, AST CSS scoping |

Programmatic & toolchain subpath exports:
- `lion-report`: pure Vanilla TypeScript compiler, `checkReport`, `buildReport`, `guardSingleFile`, L4 catalog, and 4-tier `AssetResolver`
- `lion-report/vite`: Vite 8 plugin (`lionReport`, `createLionReportVitePlugin`, `startDevServer`)
- `lion-report/cordis`: Cordis 4 `ReportService`, `CordisPluginHost`, and built-in compiler/CLI plugins

## Three-Kind Pure-Data Asset Model

All built-in and shareable assets follow a strict declarative composition model with fixed-filename allowlists and **zero build-time code** (`.js`/`.ts` files inside shared asset directories are rejected):

1. **Theme** (`assets/themes/<name>/` or `.lion-report/themes/<name>/`): `DESIGN.md` semantic color/typography/spacing/radius tokens + optional `theme.css` overrides + `manifest.json`.
2. **Component** (`assets/components/<Name>/` or `.lion-report/components/<Name>/`): atomic Light DOM `<lr-*>` block/inline primitive (`template.liquid` + Draft 2020-12 `schema.json` + optional `style.css` scoped via Lightning CSS + `manifest.json` in `0.1`).
3. **Template** (`assets/templates/<name>/` or `.lion-report/templates/<name>/`): document skeleton (`layout.liquid` + `style.css` + optional `print.css` and `starter.mdx` + `manifest.json`), declaring `requires.components` and optional `defaultTheme`.

Built-in L4 primitives: `Callout`, `KpiGrid`, `Compare`, `Timeline`, `Decision`, `Figure`, `Badge`.

### Installing & Managing Shareable Assets (`registry.json` `0.1`)

Install pure-data themes, components, or templates from a local path, GitHub shorthand, HTTPS URL, or named registry in `.lion-report/config.json#registries`. Every download is staged in `os.tmpdir()`, verified against the static security review gate, and recorded in `.lion-report/lock.json` (`synced` / `customized` / `local`):

```bash
# Add a theme, component, or template (auto-resolves requires.components & defaultTheme)
npx lion-report add github:owner/repo#@scope/my-template
npx lion-report add ./local-registry#@demo/NoteBadge

# Update synced assets (skips locally customized assets unless --force)
npx lion-report update

# Eject a built-in asset for local editing (or detach a locked asset)
npx lion-report assets eject @lion-report/editorial

# Remove an installed asset (blocks if referenced by another local template)
npx lion-report remove @demo/NoteBadge
```

## Official Visualization Plugins

`lion-report` separates pure-data styling/layout assets from build-time **Cordis Capability Plugins** pinned in `package.json` and enabled in `.lion-report/config.json#plugins`. All plugin output passes `guardSingleFile()` and `<meta>` CSP unconditionally.

- **`@lion-report/plugin-vega`** (`packages/plugin-vega`): compiles ```` ```vega ```` and ```` ```vega-lite ```` (JSON/YAML) fences into build-time static inline SVGs with CJK font defaults, deterministic ID scoping, and light/dark theme variables.
- **`@lion-report/plugin-graphviz`** (`packages/plugin-graphviz`): compiles ```` ```dot ```` and ```` ```graphviz ```` fences via `@viz-js/viz` (pure WebAssembly, zero native `.node` binaries) into CJK-safe static inline SVGs.

```json
{
  "plugins": ["@lion-report/plugin-vega", "@lion-report/plugin-graphviz"]
}
```

## Agent Skill (Bundled)

This package ships a static in-repo Agent Skill at `skills/lion-report/SKILL.md` so AI coding agents can run `lion-report catalog --prompt`, author Safe MDX reports, validate with `lion-report check`, and compile deterministic single-file HTML without guessing component props.

## Showcase Example

Build the self-hosted bilingual showcase (combining built-in L4 components, Shiki, KaTeX, Vega-Lite, and Graphviz):

```bash
pnpm build:showcase
```

## Development Status

Milestones `M0`–`M3` for `v0.1.0` are complete: pure Vanilla single-file compiler, isomorphic `manifest 0.1` assets, `<meta>` CSP Single-File Guard, Cordis 4 `CordisPluginHost`, Vite 8 + Lightning CSS toolchain, `registry.json` (`0.1`) asset distribution & lifecycle CLI, official `@lion-report/plugin-{vega,graphviz}` workspace plugins, bundled Agent Skill, and self-hosted bilingual Showcase. Track architecture & milestones in [docs/issues/I-02-oss-v01-implementation-plan.md](docs/issues/I-02-oss-v01-implementation-plan.md) and [docs/ROADMAP.md](docs/ROADMAP.md).

## License

[MIT](LICENSE)
