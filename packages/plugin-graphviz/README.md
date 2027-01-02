# @lion-report/plugin-graphviz

Headless **Graphviz DOT** SVG diagram plugin for [`lion-report`](../../README.md).

- Pure WebAssembly rendering via `@viz-js/viz` (**0 native `.node` binaries**).
- Built-in CJK + Latin safe node margin (`margin="0.28,0.14"`) calibrated against headless WASM glyph bounds, plus light/dark theme adaptive strokes and typography.
- Deterministic SVG ID scoping (`lr-dot-<lang>-<index>-*`) preventing DOM collisions across multiple diagrams and `--alt` bilingual panes.
- Preflight `lion-report check` validation (`plugin-render-failed`, exit `1`) and unconditional `guardSingleFile()` + `<meta>` CSP compliance.

## Installation

```bash
pnpm add lion-report @lion-report/plugin-graphviz
```

## Configuration

Enable the plugin in `.lion-report/config.json`:

```json
{
  "schemaVersion": "0.1",
  "plugins": [
    "@lion-report/plugin-graphviz"
  ]
}
```

Optional typed configuration (`engine`: `dot | neato | fdp | sfdp | circo | twopi`, `nodeMargin`, `fontName`, `maxSourceBytes`):

```json
{
  "schemaVersion": "0.1",
  "plugins": [
    ["@lion-report/plugin-graphviz", { "engine": "dot", "nodeMargin": "0.28,0.14" }]
  ]
}
```

## Usage in Markdown / MDX

Use `` ```dot `` or `` ```graphviz `` fenced code blocks:

````markdown
```dot
digraph Pipeline {
  rankdir=LR;
  A [label="Markdown / MDX"];
  B [label="Safe Gate + LiquidJS"];
  C [label="Offline HTML (CSP)"];
  A -> B -> C;
}
```
````

## License

MIT
