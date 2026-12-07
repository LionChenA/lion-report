export const KITCHEN_SINK_MDX = `---
title: "Lion-Report Kitchen Sink"
subtitle: "七原语全量演示页"
lang: zh
template: brief
summary: "一页覆盖全部 7 个内建原语、GFM 表格、代码块与 <details> 折叠,用于 Playground 与回归验证。"
---

## 原语总览

<Callout tone="info" title="提示">本页由 \`lion-report dev\` 的内置 Kitchen-Sink 生成,修改 \`--theme\` 即时换肤。</Callout>

<KpiGrid columns={3} items={[{ label: "原语", value: "7", delta: "built-in", tone: "success" }, { label: "运行时", value: "0 KB", tone: "neutral" }, { label: "产物", value: "1 file", tone: "caution" }]} />

## 对比与时间线

<Compare caption="Vanilla vs 框架方案" highlight={1} compact={false}>

| 方案 | 运行时体积 | 离线可用 |
| --- | --- | --- |
| Vanilla + Astro 静态 | 0 KB | 完全 |
| 岛屿框架 | 40 KB+ | 部分 |

</Compare>

<Timeline items={[{ date: "2026-12-05", title: "Node 24 实证探针", status: "done", detail: "70/70 断言通过" }, { date: "2026-12-07", title: "Demo v0 渲染管线", status: "active" }, { date: "2026-12-14", title: "对外开源", status: "pending" }]} />

<Decision title="运行时保持纯 Vanilla" status="approved" date="2026-12-01" owner="lion-report">零水合、零 client:* 指令,单文件离线打开即用。</Decision>

## 图表与状态

<Figure src="./sample.svg" alt="单文件管线示意" caption="Markdown 进入,report.html 出" source="S-03" width="wide" />

构建状态:<Badge tone="success">shipped</Badge> · 评审状态:<Badge tone="caution">draft</Badge> · 风险:<Badge tone="danger">none</Badge>

## 行内元素与折叠

<details>
<summary>更多细节(点击展开)</summary>

包含 \`inline code\`、<kbd>Ctrl</kbd> + <kbd>B</kbd>、<mark>高亮</mark> 与 <abbr title="Single-File Guard">SFG</abbr>。

1. 列表项一
2. 列表项二

</details>

\`\`\`bash
pnpm exec lion-report build report.md --theme editorial
\`\`\`

> 引用块:报告正文从 ## 开始,标题 H1 由模板从 frontmatter 渲染。
`;

export const KITCHEN_SINK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="160" viewBox="0 0 480 160">
  <rect width="480" height="160" fill="#F8F6F1"/>
  <rect x="16" y="40" width="120" height="80" rx="8" fill="#1D4058"/>
  <rect x="180" y="40" width="120" height="80" rx="8" fill="#A83E28"/>
  <rect x="344" y="40" width="120" height="80" rx="8" fill="#1A1917"/>
  <text x="76" y="86" text-anchor="middle" font-family="monospace" font-size="14" fill="#F8F6F1">.md</text>
  <text x="240" y="86" text-anchor="middle" font-family="monospace" font-size="14" fill="#FFFFFF">gate+guard</text>
  <text x="404" y="86" text-anchor="middle" font-family="monospace" font-size="14" fill="#F8F6F1">.html</text>
</svg>
`;
