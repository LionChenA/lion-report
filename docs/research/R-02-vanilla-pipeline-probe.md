---
reactor: true
kind: research
phase: stone
observed_at: "2026-12-13"
method: "Isolated /tmp/lr-r02-probe live empirical probe: 7 checks (pipeline parity, Shiki precompiled, KaTeX 20 woff2, live file:// CSP via headless WebView, Node 24 SSE dev server, install footprint, Vega-Lite & Graphviz CJK SVG)"
scope: "Pure-JS replacement stack for Astro core (unified, liquidjs, ajv Draft 2020-12, PostCSS, parse5, @shikijs/core + langs-precompiled, katex, node:http/fs.watch/SSE, vega-lite, @viz-js/viz + dot2svg) under Node v24.22.1"
sources:
  - "docs/research/evidence/infra-landscape-2026-12.md"
  - "docs/research/evidence/charts-evaluation-2026-12.md"
---
# R-02 · Pure-JS Vanilla Pipeline & Dual-Plugin Probe

> Isolated `/tmp/lr-r02-probe` empirical run conducted on 2026-12-13 with zero `src/` edits, calibrating the CI budgets and M2 toolchain convergence (`7/7` PASS). ^r02f10

## Verified Environment (exact)

```text
node v24.22.1 · pnpm 12.26.0 · darwin arm64
Core: unified 11.0.5 · remark-parse 11.0.0 · remark-gfm 4.0.1 · remark-frontmatter 5.0.0
      remark-mdx 3.1.1 · remark-rehype 11.1.2 · rehype-stringify 10.0.1 · vfile 6.0.3
      liquidjs 10.31.0 · ajv 8.20.0 · postcss 8.5.35 · postcss-selector-parser 7.2.1
      postcss-value-parser 4.2.0 · parse5 8.1.1 · katex 0.19.1
      @shikijs/core 4.6.1 · @shikijs/engine-javascript 4.6.1 · @shikijs/langs-precompiled 4.6.1 · @shikijs/themes 4.6.1
Plugins: vega 6.4.2 · vega-lite 6.5.0 · @viz-js/viz 3.32.0 · @viz-js/dot2svg 1.1.0 · ajv 8.20.0
```

## Probe Summary (7/7 PASS)

| Check | Subject | Result | Key Measurement |
|---|---|---|---|
| 1 | `unified` + `liquidjs` 4-point sandbox + `ajv` 2020-12 + PostCSS + `parse5` Guard across 2×2×2 matrix | PASS | **128.52 ms** total; `liquidjs` compile+render **2.44 ms**; 8/8 matrix cells clean |
| 2 | `@shikijs/langs-precompiled` (25 curated langs) + JS regex engine | PASS | Lazy 1-lang init **119.45 ms** + block **92.21 ms** (**211.67 ms** total); eager 25-lang init **212.4 ms** + TS block **51.32 ms** (down from 306–470 ms uncompiled) |
| 3 | `katex` `htmlAndMathml` (20 inlined `.woff2`) vs `mathml` | PASS | 20 `.woff2` = **253.7 KB** raw / **338.3 KB** base64; CSS **24.2 KB** raw -> **359.6 KB** inlined; 0 Guard violations |
| 4 | Live `<meta>` CSP enforcement under `file://` (headless WebKit `Bun.WebView`) | PASS | SHA-256-hashed L1 script ran (`true`), unhashed inline blocked (`false`), `fetch()` blocked (`true`), `vscode:` & `file:` `<a>` preserved |
| 5 | Node 24 native `node:http` + `fs.watch` + SSE dev server | PASS | Boot **20.37 ms**; reload event latency **2.57 ms**; `stop()` ECONNREFUSED-verified |
| 6 | Clean isolated install footprint & native binary scan vs `R-01` | PASS (calibrated) | Core w/ umbrella `shiki`: **51 MB**, **0** native bins (repo baseline `node_modules`: **353 MB**); plugins: **31 MB** |
| 7 | Headless Node/WASM CJK + Latin SVG output (`vega-lite`, `@viz-js/viz` + `dot2svg`) | PASS | Vega-Lite **89.58 ms** (6,934 B SVG); Graphviz **55.31 ms** (2,480 B SVG), `dot2svg` **2,247 B**; CJK strings preserved |

## Key Empirical Findings & Gotchas

1. **LiquidJS 4-point sandbox**: `strictVariables: true`, `strictFilters: true`, `ownPropertyOnly: true`, `outputEscape: "escape"` all enforced strictly; overriding `include`, `render`, `layout`, `block`, and `raw` with throwing tags rejects them at parse time (`tag-forbidden:<name>`). Trusted `{% slot %}` and `{% region %}` tags work cleanly without weakening escaping on regular expressions.

2. **PostCSS Guard scoping & font-face guard**: Scoping must skip rules inside `@keyframes` and `@font-face` and leave `@`-rules intact. `postcss-value-parser` rejects `@import` and `url("https://...")` while accepting `data:font/woff2;base64,...` cleanly (0 violations across the full rewritten KaTeX stylesheet).

3. **Shiki precompiled module names & lazy loading**: Under `@shikijs/langs-precompiled@4.6.1`, the module identifiers are `shellscript` (not `shell`) and `regexp` (not `regex`). All 25 curated languages loaded cleanly. Importing all 25 eagerly took **805.14 ms** and **+55 MB** RSS; lazy-loading only the languages present in a document took **211.67 ms** for a single TypeScript block.

4. **Umbrella `shiki` dependency trap (footprint calibration)**: Installing the umbrella `shiki@4.6.1` pulled in `@shikijs/langs@4.6.1` (11 MB), `shiki@4.6.1` (3.9 MB), `oniguruma-to-es` (1.0 MB), and `oniguruma-parser` (1.0 MB), inflating core `node_modules` from ~34 MB to **51 MB**. Core **must depend only on** `@shikijs/core` + `@shikijs/engine-javascript` + `@shikijs/themes` + bundled/curated 25 precompiled lang files (avoiding both umbrella `shiki` and the full 10 MB `@shikijs/langs-precompiled` package when publishing), meeting the `<= 25 MB` target with **0 native binaries** (`.node`/`.dylib`/`.so`; see the M2-C/M2-D note below for the landed 5-unit `USS/PSS` partition retaining official `@shikijs/langs-precompiled` inside `builtin-shiki`).

5. **KaTeX exact font delta**: `katex@0.19.1` ships exactly 20 `.woff2` files totaling **253.7 KB** raw (**338.3 KB** base64). Single sample formula: `htmlAndMathml` = **6,345 B** vs `mathml` = **557 B**. Zero bytes added when a document has no math nodes.

6. **Headless `file://` CSP proof**: `<meta http-equiv="Content-Security-Policy">` with `default-src 'none'; connect-src 'none'; script-src 'sha256-...'` enforced all three invariants in a real WebKit engine over `file://`: permitted the hashed L1 script, blocked the unhashed inline `<script>`, and rejected `fetch('https://example.com')`.

7. **Dual visualization plugin CJK check**: Both `vega-lite` (`6.5.0`) and `@viz-js/viz` (`3.32.0`) + `@viz-js/dot2svg` (`1.1.0`) rendered headless SVG containing mixed CJK + Latin labels with zero crashes; default `margin="0.28,0.14"` on Graphviz nodes kept SVG generation fast (**55.31 ms**).

## Calibrated Single-Run Baselines & Footprint Targets (for `I-02` M1)

- Clean core unpacked footprint: **<= 25 MB** (with umbrella `shiki` excluded and 25 precompiled langs bundled) and **0** native binaries.
- Plain-doc `check` / `build` pipeline: **<= 250 ms** `check`, **<= 400 ms** `build` (observed **128.52 ms** end-to-end across 8 matrix cells).
- Shiki TS + KaTeX `build` (lazy single-lang load): **<= 600 ms** (observed **~267 ms** combined: 211.67 ms Shiki + 55.02 ms KaTeX).
- Dev server boot: **<= 100 ms** (observed **20.37 ms** vs Astro **85 ms** in `R-01`).

## M2-C / M2-D Architecture Convergence Note (2026-12-16)

- **Toolchain & direct MDAST convergence (`D-03`, `D-05`)**: Checks 1 and 5 originally evaluated the 3-package `postcss*` stack, 5 HAST/VFile intermediaries (`remark-frontmatter`, `remark-rehype`, `rehype-stringify`, `hast-util-to-html`, `vfile`), and a hand-rolled `node:http` + `fs.watch` + SSE server; during `M2-C` and `M2-D`, these were superseded by direct MDAST compilation, `lightningcss` (`1.33.0`, CSS Nesting lowering, recursive `:is/:where/:not/:has/:nth-child` selector guard, `<lr-*>` auto-scoping, `minify: true`), and Vite 8 (`vite@8.4.1`, `lion-report/vite` Oxc pipeline, `< 5 ms` zero-reload `lr:css-update` HMR, `ssrLoadModule` plugin reload, and in-memory `vite.build` L1 behavior bundling).
- **5-unit physical storage ledger (`scripts/verify-hygiene.ts`)**: Check 6's single-bucket `<= 25 MB / 0 native bins` calibration is enforced in CI via per-plugin `(dev, ino)`-deduplicated `USS/PSS` + 4 KiB block accounting: `lion-report:kernel` measures **22.41 MiB PSS** across 88 packages with **0** `.node` binaries (`<= 25 MiB`), `builtin-shiki` **15.11 MiB** (**0** `.node`), `builtin-katex` **9.35 MiB** (**0** `.node`), `builtin-assets` **0.21 MiB**, and `vite-toolchain` **32.00 MiB** (**3** allowlisted N-API `.node` bindings; **79.07 MiB** deduplicated total).
