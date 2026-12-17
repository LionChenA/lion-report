import type { ResolvedAssetCatalog } from "../assets/index.ts";
import { BUILTIN_PRIMITIVES } from "../catalog/index.ts";
import { DEFAULT_REPORT_CONFIG, ReportFrontmatterSchema } from "../config/index.ts";
import type { ReportCatalog, ReportConfig, ReportLang } from "../types.ts";
import { extractSchemaPropRows, renderPrimitiveGuideSection } from "./specimens.ts";

export const SHOWCASE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="168" viewBox="0 0 720 168">
  <rect width="720" height="168" rx="10" fill="#1D4058"/>
  <rect x="24" y="34" width="144" height="100" rx="8" fill="#F8F6F1"/>
  <rect x="204" y="34" width="144" height="100" rx="8" fill="#A83E28"/>
  <rect x="384" y="34" width="144" height="100" rx="8" fill="#242320"/>
  <rect x="564" y="34" width="132" height="100" rx="8" fill="#82B3D6"/>
  <text x="96" y="80" text-anchor="middle" font-family="monospace" font-size="13" font-weight="700" fill="#1A1917">.md / .mdx</text>
  <text x="96" y="102" text-anchor="middle" font-family="sans-serif" font-size="11" fill="#52504A">Zero-Import AST</text>
  <text x="276" y="80" text-anchor="middle" font-family="monospace" font-size="13" font-weight="700" fill="#FFFFFF">Safe MDX</text>
  <text x="276" y="102" text-anchor="middle" font-family="sans-serif" font-size="11" fill="#F8F6F1">Ajv 2020-12</text>
  <text x="456" y="80" text-anchor="middle" font-family="monospace" font-size="13" font-weight="700" fill="#EDEAE2">Pure Liquid</text>
  <text x="456" y="102" text-anchor="middle" font-family="sans-serif" font-size="11" fill="#B0ABA0">Lightning CSS + Shiki</text>
  <text x="630" y="80" text-anchor="middle" font-family="monospace" font-size="13" font-weight="700" fill="#0E1922">report.html</text>
  <text x="630" y="102" text-anchor="middle" font-family="sans-serif" font-size="11" fill="#1A1917">CSP + Guard</text>
</svg>
`;

export interface GenerateShowcaseOptions {
  readonly catalog: ReportCatalog;
  readonly assetCatalog?: ResolvedAssetCatalog | undefined;
  readonly config?: ReportConfig | undefined;
  readonly template?: string | undefined;
  readonly theme?: string | undefined;
  readonly svgRelPath?: string | undefined;
}

export interface ShowcaseBundle {
  readonly zhMdx: string;
  readonly enMdx: string;
  readonly svg: string;
}

const BUILTIN_NAMES: ReadonlySet<string> = new Set(BUILTIN_PRIMITIVES.map((p) => p.name));

function renderFrontmatterTable(lang: ReportLang): string {
  const zh = lang === "zh" || lang.startsWith("zh-");
  const rows = extractSchemaPropRows(ReportFrontmatterSchema);
  const header = zh
    ? "| 字段 | 类型约束 | 必填 | 说明 |\n| --- | --- | --- | --- |"
    : "| Field | Schema Type | Required | Purpose |\n| --- | --- | --- | --- |";
  const notesZh: Readonly<Record<string, string>> = {
    title: "报告唯一 H1 标题（正文请从 `##` 开始）",
    subtitle: "副标题导语",
    lang: "BCP-47 文档语言标签（如 `en`、`zh`、`ja`）",
    template: "布局骨架（如 `brief` / `research` 或 `@scope/name`）",
    theme: "视觉主题名称、`@scope/name` 或 `DESIGN.md` 路径",
    date: "可选 `YYYY-MM-DD`；省略时隐藏日期以保证字节级 100% 确定性构建",
    author: "作者或团队署名",
    tags: "最多 8 个元数据标签",
    summary: "头部执行摘要卡片文本",
    toc: "显式覆盖模板默认目录开关",
  };
  const notesEn: Readonly<Record<string, string>> = {
    title: "Sole H1 report heading (start body headings at `##`)",
    subtitle: "Optional lead subtitle",
    lang: "BCP-47 document language tag (e.g. `en`, `zh`, `ja`)",
    template: "Layout skeleton (`brief` / `research` or `@scope/name`)",
    theme: "Theme name, `@scope/name`, or `DESIGN.md` path",
    date: "Optional `YYYY-MM-DD`; omit for 100% byte-deterministic rebuilds",
    author: "Author or team attribution",
    tags: "Up to 8 metadata tag chips",
    summary: "Executive summary lead card",
    toc: "Override template default table-of-contents visibility",
  };
  const lines = rows.map(
    (r) =>
      `| \`${r.name}\` | \`${r.typeSummary}\` | ${r.required ? (zh ? "是" : "Yes") : zh ? "否" : "No"} | ${(zh ? notesZh[r.name] : notesEn[r.name]) ?? "-"} |`,
  );
  return [header, ...lines].join("\n");
}

function renderAssetInventoryTable(
  assetCatalog: ResolvedAssetCatalog | undefined,
  lang: ReportLang,
): string {
  const zh = lang === "zh" || lang.startsWith("zh-");
  const header = zh
    ? "| 资产类别 | 作用域 ID | 生效层级 | 状态 | 版本 | 描述 |\n| --- | --- | --- | --- | --- | --- |"
    : "| Kind | Scoped ID | Winning Tier | Ownership | Version | Description |\n| --- | --- | --- | --- | --- | --- |";
  if (!assetCatalog) {
    return `${header}\n| theme | \`@lion-report/editorial\` / \`@lion-report/technical\` | Tier 4 | builtin | 0.1.0 | ${zh ? "内置双主题" : "Built-in themes"} |`;
  }
  const rows: string[] = [];
  for (const bucket of [assetCatalog.themes, assetCatalog.templates, assetCatalog.components]) {
    for (const asset of bucket.values()) {
      rows.push(
        `| \`${asset.manifest.kind}\` | \`${asset.id}\` | Tier ${String(asset.tier)} | \`${asset.ownershipState}\` | \`${asset.manifest.version}\` | ${asset.manifest.description} |`,
      );
    }
  }
  return [header, ...rows].join("\n");
}

function generateSingleLangDoc(lang: ReportLang, options: GenerateShowcaseOptions): string {
  const zh = lang === "zh" || lang.startsWith("zh-");
  const cfg = options.config ?? DEFAULT_REPORT_CONFIG;
  const svgRelPath = options.svgRelPath ?? "./showcase.svg";
  const templateLine = options.template ? `\ntemplate: ${JSON.stringify(options.template)}` : "";
  const themeLine = options.theme ? `\ntheme: ${JSON.stringify(options.theme)}` : "";
  const primitiveSections = options.catalog
    .list()
    .map((p) => renderPrimitiveGuideSection(p, lang, svgRelPath, BUILTIN_NAMES.has(p.name)))
    .join("\n\n");

  const maxImgMb =
    cfg.limits.maxImageBytes === 0
      ? zh
        ? "不限 (0)"
        : "Unlimited (0)"
      : `${(cfg.limits.maxImageBytes / 1_048_576).toFixed(1)} MiB`;
  const maxTotalMb =
    cfg.limits.maxTotalImageBytes === 0
      ? zh
        ? "不限 (0)"
        : "Unlimited (0)"
      : `${(cfg.limits.maxTotalImageBytes / 1_048_576).toFixed(1)} MiB`;

  return `---
title: ${JSON.stringify(zh ? "lion-report 全特性基准母版与 Product 使用指南" : "lion-report Full-Feature Benchmark & Product Authoring Guide")}
subtitle: ${JSON.stringify(zh ? "由活跃 Schema 自动生成 · Dev 视觉回归基准 × Product 所见即所得手册" : "Auto-generated from live Schemas · Dev Visual Benchmark × Product Authoring Manual")}
lang: ${lang}${templateLine}${themeLine}
author: "lion-report schema generator"
tags: ["Auto-Generated", "L1-L4", "Benchmark", "Product-Guide"]
summary: ${JSON.stringify(zh ? "本母版由当前活跃的 Frontmatter、ReportConfig、4 级密封 AssetResolver 与 L4 组件 Draft 2020-12 Schema 自动生成：既是 dev 模式与 E2E 的全变体压测基准，也是编写业务报告（Product 模式）的活体参考手册。" : "Auto-generated directly from the active Frontmatter, ReportConfig, 4-tier hermetic AssetResolver, and L4 Draft 2020-12 component schemas. Serves simultaneously as the Dev/E2E visual benchmark and the live Product-mode authoring guide.")}
---

## ${zh ? "1. Product 模式快速上手与配置契约" : "1. Product Authoring Quick-Start & Configuration"}

<Callout tone="verdict" title=${JSON.stringify(zh ? "两条编写铁律" : "Two Core Authoring Rules")}>
${
  zh
    ? "1. 纯文本报告直接写标准 `.md`（零语法负担）；需要调用 L4 语义原语时使用 `.mdx`，无需且禁止写 `import` / `export` / `{表达式}`。\n2. 在 `.lion-report/` 下新增或修改主题、模板、组件或编辑业务 `.mdx` 时，`lion-report dev` 会自动重新生成本母版并热更新页面。"
    : "1. Write plain prose in `.md`; use `.mdx` when invoking L4 primitives—never write `import`, `export`, or `{expressions}`.\n2. Editing your report or `.lion-report/` assets during `lion-report dev` hot-reloads the preview and auto-updates this guide."
}
</Callout>

### ${zh ? "Frontmatter 字段契约 (.strict())" : "Frontmatter Schema (.strict())"}

${renderFrontmatterTable(lang)}

### ${zh ? "当前生效策略与常用 CLI 命令" : "Active Policy & CLI Cheat-Sheet"}

- **${zh ? "当前图片限额" : "Active Media Limits"}**: ${zh ? "单图" : "Per image"} \`${maxImgMb}\` · ${zh ? "总量" : "Total"} \`${maxTotalMb}\` · **${zh ? "双语打印" : "Bilingual Print"}**: \`${cfg.print.bilingualMode}\` · **Theme Toggle**: \`${String(cfg.themeToggle)}\`

\`\`\`bash
lion-report init [dir] --template research --lang en
lion-report dev report.mdx
lion-report check report.mdx --alt report.zh.mdx
lion-report build report.mdx --alt report.zh.mdx --theme editorial --template research
lion-report catalog --prompt
lion-report assets
\`\`\`

## ${zh ? "2. L2 Markdown 与 L3 原生标签排版基准" : "2. L2 Markdown & L3 Native HTML Benchmark"}

### ${zh ? "列表、引用、代码块与安全转义" : "Lists, Blockquotes, Code Blocks & Escaping"}

${
  zh
    ? '行内排版支持 `inline code`、快捷键 <kbd>Cmd</kbd> + <kbd>P</kbd>、<mark>重点标记</mark>、缩写 <abbr title="Single-File Guard">SFG</abbr>、下标 H<sub>2</sub>O、上标 2<sup>10</sup> 以及长路径软换行 `src/core/`<wbr />`showcase/generator.ts`。'
    : 'Inline typography supports `inline code`, shortcuts <kbd>Cmd</kbd> + <kbd>P</kbd>, <mark>highlights</mark>, <abbr title="Single-File Guard">SFG</abbr>, H<sub>2</sub>O, 2<sup>10</sup>, and soft breaks `src/core/`<wbr />`showcase/generator.ts`.'
}

> ${zh ? "引用块基准：所有标题、表格数字（tabular-nums）与卡片圆角均消费 L1 语义变量，支持打印自动浅色与折叠块自动展开。" : "Blockquote benchmark: headings, tabular numerals, and radii consume L1 tokens with automatic print-light and details expansion."}

1. ${zh ? "前置门禁：Frontmatter + 4 级密封资产 + 闭集 Safe MDX AST 校验" : "Fail-fast preflight: Frontmatter + 4-tier hermetic assets + closed-catalog Safe MDX gate"}
2. ${zh ? "纯 JS 编译：4 点锁定 Liquid 沙箱 + Lightning CSS `<lr-*>` 作用域隔离 + 按需 Shiki/KaTeX" : "Pure-JS compile: 4-point Liquid sandbox + Lightning CSS `<lr-*>` scoping + lazy Shiki/KaTeX"}
3. ${zh ? "纯度守卫：parse5 Single-File Guard + SHA-256 CSP 校验通过后同目录原子落盘" : "Purity guard: parse5 Single-File Guard + SHA-256 CSP verified before atomic file rename"}

\`\`\`html
<!-- Escaped HTML inside fenced code never triggers false Single-File Guard failures -->
<script src="https://evil.example/payload.js"></script>
<iframe src="https://evil.example/frame"></iframe>
\`\`\`

### ${zh ? "原生 GFM 表格与 L3 折叠交互" : "Native GFM Table & L3 Collapsible Details"}

| ${zh ? "层级" : "Layer"} | ${zh ? "职责" : "Responsibility"} | ${zh ? "运行时开销" : "Runtime Cost"} | ${zh ? "状态" : "Status"} |
| --- | --- | --- | --- |
| L1 Tokens | \`DESIGN.md\` 24-slot \`light-dark()\` CSS | 0 KB JS | Ready |
| L2 Safe MDX | 5-node AST whitelist + JSON literal props | 0 KB JS | Ready |
| L3 Native UI | 10 safe HTML tags (\`details\`, \`kbd\`, \`mark\`...) | 0 KB JS | Ready |
| L4 Primitives | Closed active catalog (\`${String(options.catalog.list().length)}\` active) | 0 KB JS | Ready |

<details>
<summary>${zh ? "展开核验 L3 `<details>` 原生无脚本折叠块与 `<hr />` 分隔线" : "Expand to verify L3 `<details>` zero-JS disclosure & `<hr />` divider"}</summary>

${zh ? "无需任何客户端水合框架即可交互；按 `Cmd + P` 打印时根据 `print.expandDetails` 自动展开。" : "Interactive with zero client framework JS; automatically expands in `@media print` when `print.expandDetails` is enabled."}

<hr />

${zh ? "分隔线下方补充说明：支持行内 `<br />` 强制换行。<br />第二行核验完毕。" : "Below the horizontal rule: supports explicit `<br />` line breaks.<br />Second line verified."}

</details>

## ${zh ? `3. L4 活跃原语全变体基准与用法指南（共 ${String(options.catalog.list().length)} 项）` : `3. L4 Active Primitive Matrix & Usage Guide (${String(options.catalog.list().length)} Active)`}

${primitiveSections}

## ${zh ? "4. 当前生效的四级密封资产清单与安全红线" : "4. Active 4-Tier Hermetic Asset Inventory & Safety Guardrails"}

${renderAssetInventoryTable(options.assetCatalog, lang)}
`;
}

export function generateShowcaseBundle(options: GenerateShowcaseOptions): ShowcaseBundle {
  return {
    zhMdx: generateSingleLangDoc("zh", options),
    enMdx: generateSingleLangDoc("en", options),
    svg: SHOWCASE_SVG,
  };
}
