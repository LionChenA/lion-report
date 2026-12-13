# Chart & Diagram Candidates Evaluation Evidence (2026-12-13)

> Unmarked raw research evidence for Ticket 07 (`Q4`/`Q7`, chart plugin selection). Compiled 2026-12-13 from primary-source `librarian` runs against official galleries/docs, academic papers (Crossref/OpenAlex/arXiv), GitHub issues/source trees, and npm metadata, paired with earlier npm/GitHub metrics in [infra-landscape-2026-12.md](./infra-landscape-2026-12.md). Claims without primary empirical sources fetched in this run are explicitly labeled unverified.

## Summary Matrix

| Dimension | Vega-Lite (`vega-lite` + `vega`) | Graphviz (`@viz-js/viz`) | Apache ECharts (`echarts`) |
|---|---|---|---|
| **Primary Domain** | Statistical & scientific data charts (Grammar of Graphics) | Relational/structural diagrams (DAG, architecture, FSM, ER/UML) | General-purpose & BI dashboard charts |
| **Package Footprint (npm unpacked)** | `vega-lite@6.5.0` 5.67 MB + `vega@6.4.2` 3.56 MB (~9.23 MB) | `@viz-js/viz@3.32.0` 4.77 MB (0 deps, bundled Emscripten WASM) | `echarts@6.1.0` **~60.3 MB** (`60,297,703` bytes, 1,347 files; `echarts/core` tree-shaking shrinks frontend bundles only, NOT npm install size) |
| **Weekly Downloads / Stars / License** | 2.6M / 5.6k (`vega` 12.1k) / BSD-3-Clause | 435k / 4.4k / MIT | 11.9M / 67.9k / Apache-2.0 |
| **Foundational Paper & Citations** | Satyanarayan et al. (2017), *IEEE TVCG* (InfoVis Best Paper) — **744 Crossref citations** | Gansner & North (2000) *SPE* (**1,570** OpenAlex); Gansner et al. (1993) *IEEE TSE* (**812** OpenAlex) | Li et al. (2018), *Visual Informatics* — **278 Crossref citations** |
| **Zero-Browser Node SVG API** | `vega.View(..., { renderer: 'none' }).toSVG()` (async Promise) | `instance()` -> `viz.renderString(src, { format: 'svg', engine: 'dot' })` | `echarts.init(null, null, { renderer: 'svg', ssr: true, width, height }).renderToSVGString()` |
| **SVG ARIA in Headless Node** | Built-in (`config.aria`, default `true`) | Basic SVG output | **Throws `TypeError` crash** when `aria: { enabled: true }` in Node SSR ([apache/echarts#19191](https://github.com/apache/echarts/issues/19191)) |
| **Pure-JSON / Strict Schema Fit** | Native JSON + official [JSON Schema v6.json](https://vega.github.io/schema/vega-lite/v6.json) | Plain-text DOT grammar (quoting & HTML `<TABLE>` XML rules) | Single `option` object, but idiomatic JS callbacks (`formatter`, `symbolSize`) break pure JSON |
| **Headless Node Text / CJK Pitfalls** | Raster-vs-SVG canvas `measureText` mismatch clips labels ([vega#2940](https://github.com/vega/vega/issues/2940)); font metrics open ([vega#2396](https://github.com/vega/vega/issues/2396)); no native LaTeX ([vega#4359](https://github.com/vega/vega/issues/4359)) | Zero `pango`/`fontconfig` in WASM build (fallback width table -> CJK/non-ASCII needs padding); dated defaults without `dot2svg` theme attrs | Fixed `width`/`height`; no tooltip in SSR SVG ([echarts#21534](https://github.com/apache/echarts/issues/21534)); historical SSR font-size legend overlap ([echarts#17326](https://github.com/apache/echarts/issues/17326)) |

---

## 1. Vega-Lite (`vega-lite@6.5.0` + `vega@6.4.2` + `vega-themes`)

### Concrete Claimed Visual Effects & Official Gallery Showcase
- **Official Gallery**: [vega.github.io/vega-lite/examples/](https://vega.github.io/vega-lite/examples/)
- **Statistical & Uncertainty Graphics**: First-class marks (`area`, `bar`, `circle`, `line`, `point`, `rect`, `rule`, `geoshape`, `square`, `text`, `tick`) ([mark docs](https://vega.github.io/vega-lite/docs/mark.html)), composite statistical marks (`boxplot` 1D/2D Tukey/min-max with outliers, `errorband`, `errorbar`) ([boxplot docs](https://vega.github.io/vega-lite/docs/boxplot.html)), regression/LOESS, density/violin, histograms:
  - [Trellis Histograms](https://vega.github.io/vega-lite/examples/trellis_bar_histogram.html) · [Faceted Density Plot](https://vega.github.io/vega-lite/examples/area_density_facet.html)
- **Multi-View Composition (Academic Small Multiples & Layered Annotations)** ([composition docs](https://vega.github.io/vega-lite/docs/composition.html)):
  - *Faceting*: [Trellis Bar Chart](https://vega.github.io/vega-lite/examples/trellis_bar.html) · [Anscombe's Quartet](https://vega.github.io/vega-lite/examples/trellis_anscombe.html) · [Becker's Barley Trellis](https://vega.github.io/vega-lite/examples/trellis_barley.html) · [Compact Trellis Grid](https://vega.github.io/vega-lite/examples/facet_grid_bar.html)
  - *Repeat & Concat*: [Repeat and Layer](https://vega.github.io/vega-lite/examples/repeat_layer.html) · [Vertical Concatenation](https://vega.github.io/vega-lite/examples/vconcat_weather.html) · [Marginal Histograms](https://vega.github.io/vega-lite/examples/concat_marginal_histograms.html) · [Interactive SPLOM](https://vega.github.io/vega-lite/examples/interactive_splom.html)
  - *Layered Annotations*: [Weekly Weather Plot](https://vega.github.io/vega-lite/examples/bar_layered_weather.html) · [Wheat and Wages](https://vega.github.io/vega-lite/examples/wheat_wages.html)
- **Built-In Theme System**: [`vega/vega-themes/src`](https://github.com/vega/vega-themes/tree/main/src) ships 14 named themes (`ggplot2`, `quartz`, `fivethirtyeight`, `dark`, `latimes`, `vox`, `excel`, `googlecharts`, `powerbi`, `urbaninstitute`, and IBM Carbon `carbong10`/`carbong90`/`carbong100`/`carbonwhite`), alongside top-level `config` (`mark`, `style`, `view`, `locale`, `aria` default `true`) ([config docs](https://vega.github.io/vega-lite/docs/config.html)).
- **Static Single-File SVG vs. Browser Runtime** ([View API](https://vega.github.io/vega/docs/api/view/#view_toSVG)):
  - *Survives `renderer: 'none'` + `view.toSVG()`*: all marks, scales, axes, legends, facets, layers, statistical transforms, `vega-themes` styling, and SVG ARIA attributes. (Sync `toSVGSync()` declined in [vega#4017](https://github.com/vega/vega/issues/4017).)
  - *Lost without browser runtime*: interactive selections (brushes, pan/zoom, linked cross-filtering, hover tooltips).

### Academic Standing & Peer-Reviewed LLM / NL2VIS Benchmarks
- **Primary Paper**: Satyanarayan et al. (2017), *"Vega-Lite: A Grammar of Interactive Graphics"*, *IEEE TVCG* 23(1):341–350 ([DOI: 10.1109/tvcg.2016.2599030](https://doi.org/10.1109/tvcg.2016.2599030)), **InfoVis Best Paper Award** ([UW IDL page](https://idl.cs.washington.edu/papers/vega-lite)), **744 Crossref citations** (Dec 2026). Underpins **Altair** (Python), **JupyterLab**, **Quarto**, and **Observable** ([ecosystem](https://vega.github.io/vega-lite/ecosystem.html)).
- **Peer-Reviewed LLM / NL2VIS Benchmarks**:
  - **VisEval** (2024, [arXiv:2407.00981](https://arxiv.org/abs/2407.00981)): 2,524 NL2VIS queries across 146 databases with automated *validity, legality, and readability* checkers; documents persistent LLM errors in schema/column grounding, encoding legality, and visual readability.
  - **LIDA** (ACL 2023 Demo, [arXiv:2303.02927](https://arxiv.org/abs/2303.02927)): Grammar-agnostic LLM pipeline supporting Altair/Vega-Lite alongside matplotlib.
  - **ChartMimic** (ICLR 2025, [arXiv:2406.09961](https://arxiv.org/abs/2406.09961)): 4,800 scientific-paper figures (mostly matplotlib); even GPT-4o scored 82.2 (Direct Mimic) and 61.6 (Customized Mimic), highlighting that LLMs struggle with fine-grained visual layout/styling fidelity and benefit from strict declarative themes.
  - **NL4DV** ([ecosystem](https://vega.github.io/vega-lite/ecosystem.html)) and **Prompt4Vis** ([arXiv:2402.07909](https://arxiv.org/abs/2402.07909)) target Vega-Lite as a standard declarative visualization language. *(Unverified in this run: direct head-to-head LLM pass-rate scores of Vega-Lite vs ECharts on identical tasks.)*

### Industry & Developer Critiques + Headless Node SVG / CJK Pitfalls
- **Industry Adoption**: Kibana (Elasticsearch), Databricks, Apple, Google, Microsoft, Airbnb, Tableau, LA Times, Flourish, Kroki, PyGWalker ([homepage](https://vega.github.io/vega-lite/), [ecosystem](https://vega.github.io/vega-lite/ecosystem.html)).
- **Verified Engineering Pitfalls**:
  - **Headless Node SVG text measurement**: [`vega/vega#2940`](https://github.com/vega/vega/issues/2940) (*OPEN*): Node initializes a 1×1 raster `node-canvas` instead of `'svg'` for `measureText`; Cairo/Pango metric differences (e.g., `44` vs `40.5`) can clip right-aligned left-axis labels and small fonts. Broader font metrics tracked in [`vega/vega#2396`](https://github.com/vega/vega/issues/2396) (*OPEN*).
  - **Silent mistyped fields & debugging indirection**: [`vega/vega-lite#3576`](https://github.com/vega/vega-lite/issues/3576) (*OPEN*, silent failure when a column name/type is mistyped); [`vega/vega-lite#3789`](https://github.com/vega/vega-lite/issues/3789) (*OPEN*, opaque compiled Vega data source names); [`vega/vega-lite#7584`](https://github.com/vega/vega-lite/issues/7584) (*OPEN*, signal updates in nested group marks).
  - **No native LaTeX math in labels**: [`vega/vega-lite#2640`](https://github.com/vega/vega-lite/issues/2640) (closed), [`vega/vega#4359`](https://github.com/vega/vega/issues/4359) (*OPEN*).
  - *Unverified*: Explicit `"CJK"` issue search in `vega/vega` returned 0 results; CJK clipping in headless Node SVG must be empirically verified in `R-02`.

---

## 2. Graphviz & `@viz-js/viz` (`v3.32.0`)

### Concrete Claimed Visual Effects & Official Gallery Showcase
- **Official Gallery**: [graphviz.org/gallery/](https://graphviz.org/gallery/) · **Layout Engines**: [graphviz.org/docs/layouts/](https://graphviz.org/docs/layouts/) (`dot`, `neato`, `fdp`, `sfdp`, `circo`, `twopi`, `osage`, `patchwork`).
- **Showcase Examples**:
  - *Hierarchical cluster architectures (`dot`)*: [Clustered processes](https://graphviz.org/Gallery/directed/cluster.html) · [Linux kernel diagram](https://graphviz.org/Gallery/directed/Linux_kernel_diagram.html) · [Gradient clusters](https://graphviz.org/Gallery/gradient/cluster.html)
  - *HTML `<TABLE>` ER/UML & data structures*: [UML Class diagram](https://graphviz.org/Gallery/directed/UML_Class_diagram.html) · [Data structures](https://graphviz.org/Gallery/directed/datastruct.html) · [Table and cell gradients](https://graphviz.org/Gallery/gradient/table.html) ([shapes docs](https://graphviz.org/doc/info/shapes.html))
  - *Finite State Machines*: [FSM](https://graphviz.org/Gallery/directed/fsm.html)
  - *Large force-directed (`sfdp`)*: [Undirected Large Graph](https://graphviz.org/Gallery/undirected/root.html)
  - *Radial (`twopi`) & Treemaps (`patchwork`)*: [Twopi radial](https://graphviz.org/Gallery/twopi/twopi2.html) · [Network map](https://graphviz.org/Gallery/twopi/networkmap_twopi.html) · [`patchwork`](https://graphviz.org/docs/layouts/patchwork/)
- **Default vs. Styled Aesthetic Gap & Node WASM API**:
  - Unstyled DOT renders dated Times-Roman labels, sharp ovals/boxes, and curved splines. Modern aesthetics require explicit `fontname`, `style="rounded,filled"`, `splines=ortho`, and palette attributes.
  - `@viz-js/viz` ([github.com/mdaines/viz-js](https://github.com/mdaines/viz-js), zero native binaries via Emscripten WASM) exposes `instance()` -> `viz.renderString(src, { format: 'svg', engine: 'dot' })` ([viz.js](https://github.com/mdaines/viz-js/blob/44397a8d60f027e6b1a2f59406424c6371f4bda9/packages/viz/src/viz.js#L49-L70)). Companion [`@viz-js/dot2svg`](https://github.com/mdaines/viz-js/blob/v3/packages/dot2svg/README.md) accepts `graphAttributes`, `nodeAttributes`, and `edgeAttributes` (`-G`/`-N`/`-E`), enabling a plugin to inject `DESIGN.md`-mapped modern theme defaults automatically.

### Academic Standing & LLM Diagram-Generation Benchmarks
- **Foundational Citation Scale (OpenAlex, Dec 2026)** ([graphviz.org/theory](https://graphviz.org/theory/)):
  - Gansner & North (2000), *Software: Practice and Experience* 30(11):1203–1233 ([DOI: 10.1002/1097-024x(200009)30:11<1203::aid-spe338>3.0.co;2-n](https://doi.org/10.1002/1097-024x(200009)30:11<1203::aid-spe338>3.0.co;2-n)) — **1,570 citations**.
  - Gansner, Koutsofios, North & Vo (1993), *IEEE TSE* 19(3):214–230 ([DOI: 10.1109/32.221135](https://doi.org/10.1109/32.221135)) (`dot` Sugiyama algorithm) — **812 citations**.
  - Standard across compilers, formal methods, CS/SE, databases, and bioinformatics ([about](https://graphviz.org/about/)). Cannot render statistical/data charts.
- **LLM Diagram Benchmarks**:
  - **LegalViz** (NAACL 2025, [arXiv:2502.06147](https://arxiv.org/abs/2502.06147)): 7,010 legal-document-to-DOT pairs across 23 languages.
  - **MermaidSeqBench** ([arXiv:2511.14967](https://arxiv.org/abs/2511.14967)): 132 Mermaid sequence diagram prompts showing substantial SOTA LLM gaps in syntax and activation handling.
  - **TextFlow** ([arXiv:2412.16420](https://arxiv.org/abs/2412.16420)) & **SRA** ([arXiv:2602.13771](https://arxiv.org/abs/2602.13771)): Use Graphviz/Mermaid/PlantUML as intermediate representations for flowchart QA.
  - *Unverified*: No head-to-head arXiv benchmark directly comparing LLM syntax pass rates of DOT vs Mermaid vs D2 on identical prompts was found.

### Industry Comparisons & WASM Font / CJK Pitfalls
- **Graphviz vs. Mermaid vs. D2**: Per [Text to Diagram](https://text-to-diagram.com/) (Terrastruct/D2), Graphviz leads in deterministic algorithmic layout (`dot`/`neato`/`sfdp`/`twopi`/`patchwork`) and dense clustered DAGs, and runs headlessly in Node via 4.77 MB WASM (also a first-class [Kroki](https://kroki.io/) backend), whereas Mermaid wins on Markdown ubiquity and D2 wins on modern default aesthetics and declarative containers.
- **WASM Font Metrics & CJK Reality (`mdaines/viz-js`)**:
  - Source search for `pango` / `fontconfig` in `mdaines/viz-js` returns **0 matches**: the WASM build omits Pango/Cairo/system fonts and falls back to Graphviz's built-in text-width table. Non-ASCII / CJK glyph widths are therefore approximated and prone to clipping/overflow unless given explicit `margin`/`width` padding (must verify empirically in `R-02`).
  - Verified issues: [`#215`](https://github.com/mdaines/viz-js/issues/215) (dynamic font family), [`#71`](https://github.com/mdaines/viz-js/issues/71) (Unicode error), [`#204`](https://github.com/mdaines/viz-js/issues/204) (RuntimeError on newline-leading long labels), [`#14`](https://github.com/mdaines/viz-js/issues/14) (special character escaping).

---

## 3. Apache ECharts (`echarts@6.1.0`)

### Concrete Claimed Visual Effects & Official Gallery Showcase
- **Official Showcases**: [Features](https://echarts.apache.org/en/feature.html) · [Examples Gallery](https://echarts.apache.org/examples/en/index.html) · [Download Themes](https://echarts.apache.org/en/download-theme.html) · [Theme Builder](https://echarts.apache.org/theme-builder.html) · [SSR Handbook](https://echarts.apache.org/handbook/en/how-to/cross-platform/server/).
- **Chart Families & Components**: Broadest BI catalog (`bar`, `line`, `scatter`, `pie`, `boxplot`, `heatmap`, `sankey`, `treemap`, `sunburst`, `radar`, `gauge`, `funnel`, `candlestick`, `pictorialBar`, `themeRiver`, `chord`, `matrix`, `parallel`, `geo`/map, `custom`), paired with `visualMap`, `markLine`, `markArea`, `dataset`, `calendar`, plus WebGL 3D via ECharts GL (non-SVG).
- **Zero-JS Static Node SSR SVG vs. Client Runtime** ([SSR Handbook](https://echarts.apache.org/handbook/en/how-to/cross-platform/server/)):
  - *Works in `echarts.init(null, null, { renderer: 'svg', ssr: true, width, height }).renderToSVGString()`*: static series geometry, axes, legends, labels, and `visualMap` styling.
  - *Lost without client runtime*: fixed `width`/`height` required; interactive `tooltip` ([echarts#21534](https://github.com/apache/echarts/issues/21534), *OPEN*), `dataZoom`, `brush`, hover/click transitions, and animation loops. Lightweight `echarts/ssr/client/index` enables basic click/legend hydration but requires client JS (disallowed under Demo `0.1` L1-only static reports).

### Academic Standing & LLM Chart Benchmarks
- **Primary Paper**: Li et al. (2018), *"ECharts: A declarative framework for rapid construction of web-based visualization"*, *Visual Informatics* 2(2):136–146 ([DOI: 10.1016/j.visinf.2018.04.011](https://doi.org/10.1016/j.visinf.2018.04.011)), **278 Crossref citations** (Dec 2026), positioned against imperative D3 ([DOI: 10.1109/TVCG.2011.185](https://doi.org/10.1109/TVCG.2011.185)).
- **LLM Benchmarks**: **Prompt4Vis** ([arXiv:2402.07909](https://arxiv.org/abs/2402.07909)) cites ECharts alongside Vega-Lite as a declarative visualization language target; **ChartBench** ([arXiv:2312.15915](https://arxiv.org/abs/2312.15915)) and **ChartX** (via [arXiv:2605.06021](https://arxiv.org/abs/2605.06021)) focus on multimodal chart comprehension rather than `option` JSON generation. *(Unverified: peer-reviewed pass-rate percentages isolating ECharts `option` key-hallucination or JS `formatter` callback failures.)*

### Industry Critiques, Package Size Reality & Headless Node SSR SVG Issues
- **Adoption**: Apache Top-Level Project ([github.com/apache/echarts](https://github.com/apache/echarts), ~67.9k stars, 11.9M weekly downloads), Baidu origin, dominant in enterprise/BI and multi-language wrappers (`pyecharts`, `echarty`, `ECharts.jl`).
- **`echarts/core` Tree-Shaking vs. npm Install Footprint**: Per [Import ECharts Handbook](https://echarts.apache.org/handbook/en/basics/import/), `echarts/core` + `echarts.use([...])` only shrinks **frontend bundler output**; it does **NOT** reduce npm install size, which stays **~60.3 MB unpacked** (`60,297,703` bytes, 1,347 files per [npm metadata](https://registry.npmjs.org/echarts/latest)) because `dist/`, `lib/`, `types/`, `i18n/`, and `theme/` ship together.
- **Verified Node SSR SVG Bugs (`apache/echarts`)**:
  - **ARIA crash**: [`apache/echarts#19191`](https://github.com/apache/echarts/issues/19191) (*OPEN*): setting `aria: { enabled: true }` in Node SSR SVG throws `TypeError: Cannot read properties of null (reading 'setAttribute')`.
  - **Font & text layout**: [`apache/echarts#17326`](https://github.com/apache/echarts/issues/17326) (closed, legend item overlap in SSR SVG when `textStyle.fontSize` increased); [`apache/echarts#16127`](https://github.com/apache/echarts/issues/16127) (closed, invalid `font` properties in SSR SVG).
  - **Tooltips & Node compat**: [`apache/echarts#21534`](https://github.com/apache/echarts/issues/21534) (*OPEN*, tooltips broken in `renderToSVGString()`); [`apache/echarts#19670`](https://github.com/apache/echarts/issues/19670) (closed, Node 21.5.0 breakage).
  - **Pure-JSON friction**: Idiomatic examples rely on JS callbacks (`formatter: function(p) { ... }`, `symbolSize: function(d) { ... }` per [Style Handbook](https://echarts.apache.org/handbook/en/concepts/style/)) that cannot be represented in pure JSON.
  - *Unverified*: No dedicated open issue titled specifically for CJK clipping in `renderToSVGString()` surfaced in this search, though headless SSR text-measurement mismatches (`#17326`) are documented.
