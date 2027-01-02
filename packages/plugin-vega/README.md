# @lion-report/plugin-vega

Headless **Vega-Lite** and **Vega** SVG visualization plugin for [`lion-report`](../../README.md).

- Pure-JS headless SVG rendering (`vega-lite` + `vega`, **0 native binaries**).
- Calibrated CJK + Latin safe-margin defaults (`padding` + CJK font fallback stack) and light/dark theme adaptive CSS variables.
- Deterministic SVG ID scoping (`lr-vega-<lang>-<index>-*`) preventing DOM collisions across multiple charts and `--alt` bilingual panes.
- Preflight `lion-report check` validation (`plugin-render-failed`, exit `1`) and unconditional `guardSingleFile()` + `<meta>` CSP compliance.

## Installation

```bash
pnpm add lion-report @lion-report/plugin-vega
```

## Configuration

Enable the plugin in `.lion-report/config.json`:

```json
{
  "schemaVersion": "0.1",
  "plugins": [
    "@lion-report/plugin-vega"
  ]
}
```

Optional typed configuration (validated via Zod 4 `StandardSchemaV1`):

```json
{
  "schemaVersion": "0.1",
  "plugins": [
    ["@lion-report/plugin-vega", { "padding": 20, "maxSpecBytes": 262144 }]
  ]
}
```

## Usage in Markdown / MDX

Use `` ```vega-lite `` or `` ```vega `` fenced code blocks (JSON or YAML):

````markdown
```vega-lite
{
  "width": 420,
  "height": 200,
  "data": {
    "values": [
      { "quarter": "Q1 华东", "revenue": 120 },
      { "quarter": "Q2 华南", "revenue": 185 },
      { "quarter": "Q3 华北", "revenue": 162 }
    ]
  },
  "mark": "bar",
  "encoding": {
    "x": { "field": "quarter", "type": "nominal", "title": "Region" },
    "y": { "field": "revenue", "type": "quantitative", "title": "Revenue ($M)" }
  }
}
```
````

## License

MIT
