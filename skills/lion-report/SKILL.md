---
name: lion-report
description: Author, validate, and compile deterministic, 100% offline single-file HTML reports from Markdown and controlled MDX using lion-report. Use when turning analysis, research, decisions, or session outputs into a portable report.html.
---
# `lion-report` Agent Authoring Skill

`lion-report` compiles plain Markdown (`.md`) and controlled MDX (`.mdx`) into **100% offline, `<meta>` CSP-locked single-file `.html`** reports. Never hand-write raw HTML/CSS boilerplate for reports when `lion-report` is available.

## Core Workflow (4 Steps)

1. **Discover available L4 primitives & props**:
   ```bash
   npx lion-report catalog --prompt
   ```
   - Read the exact component names, required props, and slot rules before authoring `.mdx`.
   - Use `.md` for pure CommonMark/GFM prose (zero JSX escaping friction for `p < 0.05` or `{n}`), and `.mdx` when using L4 components (`Callout`, `KpiGrid`, `Compare`, `Timeline`, `Decision`, `Figure`, `Badge`).
2. **Author the report**:
   - Include valid YAML frontmatter (`title` required; optional `subtitle`, `lang` BCP-47 tag, `template`: `brief | research`, `theme`: `editorial | technical`, `date`: `YYYY-MM-DD`, `author`, `tags`, `summary`, `toc`).
   - Keep MDX strictly declarative: no `import`/`export`, no JS expressions (`{...}`), no inline `on*` event handlers, and no remote image URLs (`http://`/`https://`). Reference local images with relative paths (`.png`, `.jpg`, `.webp`, `.gif`, `.svg`).
   - For bilingual reports, author two parallel files (`report.en.mdx` + `report.zh.mdx`) with distinct `lang` tags and compile with `--alt`.
3. **Preflight check before building**:
   ```bash
   npx lion-report check report.mdx
   ```
   - Fix any exit-`1` gate/schema/media diagnostics using the printed `Fix:` hints.
4. **Compile single-file HTML**:
   ```bash
   npx lion-report build report.mdx -o report.html
   ```
   - Add `--alt report.zh.mdx` for bilingual single-file output, or `--json` for structured machine-readable diagnostics.

## Installing Shareable Assets & Visualization Plugins

- **Pure-data themes, components, and templates** (zero build-time JS, verified by static security gate before writing):
  ```bash
  npx lion-report add <github:owner/repo | https://... | ./local-path | @scope/name>
  npx lion-report assets
  npx lion-report update --all
  npx lion-report assets eject @lion-report/editorial
  ```
- **Data visualization plugins** (explicitly enabled in `.lion-report/config.json#plugins`):
  - `@lion-report/plugin-vega` — renders `` ```vega-lite `` and `` ```vega `` blocks to offline SVG.
  - `@lion-report/plugin-graphviz` — renders `` ```dot `` and `` ```graphviz `` blocks to offline SVG.

## Dev-State Design & Web Standards References

When authoring custom `DESIGN.md` themes or pure-data `manifest 0.1` components:
- Follow `DESIGN.md` semantic token contracts (`@google/design.md` CLI / `assets/themes/editorial/DESIGN.md`) and native `light-dark()` color pairs.
- Prefer modern native HTML/CSS (`<details>`, `:has()`, `overflow-x: auto`, CSS Nesting) aligned with `GoogleChrome/modern-web-guidance-src`; rely only on the 5 built-in L1 behaviors (`theme-toggle`, `lang-toggle`, `copy-code`, `tabs`, `sort-table`).
