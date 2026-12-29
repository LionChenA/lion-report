# `lion-report` 开源 Demo `0.1` 及后续演进路线图

> **当前状态（2026-12-21）**：`v0.1.0` 全部四个里程碑（M0、M1、M2/M2.5、M3）已开发并验收完成，包括 `registry.json` (`0.1`) 资产分发与生命周期 CLI、`@lion-report/plugin-{vega,graphviz}` 官方图表插件、随包 `skills/lion-report/` 与双语自证 Showcase，已具备 `v0.1.0` 发版条件。
> 本文档为导览型路线图（未标注 `reactor: true`）。规范级架构契约以受控图谱为准：前提 [`P-01`](premises/P-01-context-and-boundaries.md)，决策 [`D-01`](decisions/D-01-primitives-and-safe-mdx.md)–[`D-05`](decisions/D-05-oss-asset-model-trust-and-hermetic-project.md)，规格 [`S-01`](specs/S-01-l4-catalog-and-safe-mdx-gate.md)–[`S-03`](specs/S-03-core-shell-cli-pipeline-playground.md)，执行跟踪单 [`I-02`](issues/I-02-oss-v01-implementation-plan.md)。

## 1. 定位与双轨发布边界

- **核心定位**：将日常纯 CommonMark/GFM（`.md`）与受控组件文档（`.mdx`）确定性地编译为 **100% 离线自包含、强制 `<meta>` CSP 断网保护**的单文件 `.html`。
- **双物种扩展边界**（详见 [`D-05`](decisions/D-05-oss-asset-model-trust-and-hermetic-project.md)）：
  1. **分享资产（Themes / Components / Templates）**：100% 纯数据（`DESIGN.md`、`template.liquid`、`schema.json`、Lightning CSS 递归作用域样式 + L1 内置行为声明），固定文件名白名单禁绝一切构建期 `.js`/`.ts`。
  2. **能力插件（Cordis 4 Plugins）**：项目 `config.json#plugins[]` 显式启用并在 `package.json` 锁版本，挂载 5 个标准插槽，输出无条件经 `parse5` + `lightningcss` Single-File Guard 与 CSP 终审。
- **Report / Slides 解耦**：Report 作为唯一核心包先行发布 `v0.1.0`（附可选插件 `@lion-report/plugin-{vega,graphviz}`）；Slides 原型（[`D-04`](decisions/D-04-slides-compression-and-plugin-layering.md)）封存于 `feat/slides` 分支（`v0.1` 零重依赖泄漏），于 `v0.2` 迁入 `packages/slides` 实验发布。

## 2. Demo `0.1` 里程碑进展（M0 → M3）

- **M0 · `R-02` 隔离探针与合同升格（已完成）**：完成 7 项实证测试（[`R-02`](research/R-02-vanilla-pipeline-probe.md)），`D-05` 升格 `phase: stone`。
- **M1 · Workspace 底座与三平台 CI（已完成）**：建立 `pnpm` workspace、`README.md`、`LICENSE`、`CONTRIBUTING.md`、`fixtures/` 正负向语料，以及 Ubuntu / macOS / Windows 确定性与打包门禁。
- **M2 & M2.5 · 纯 Vanilla 内核、Vite 8 工具链与基线收敛（已完成）**：
  - 淘汰 Astro 7 与 PostCSS；落地直接 MDAST 编译（`.md` 纯 CommonMark/GFM 零转义 + `.mdx` 受控组件门禁）、4 点锁死 `liquidjs`、`Ajv2020` Draft 2020-12 校验、`lightningcss` 作用域与压缩、懒加载 25 语言 Shiki 与按需 20-`woff2` KaTeX、5 个预打包 L1 行为与 `<meta>` CSP Guard。
  - 11 项内置资产（2 主题、2 模板、7 组件）100% 同构纯数据化；落地隐式 `root: true` 封闭配置、4 层 `AssetResolver`（`Tier 1..4`）、BCP-47 `locales/{en,zh}.json`、`lion-report/vite`（`< 5 ms` `lr:css-update` HMR、按需临时态 Master Guide、Shadow DOM `<lr-dev-workbench>`）及 5 单元 `USS/PSS` 物理存储账本（`kernel` `22.41 MiB PSS`、`0` `.node`）。
- **M3 · 资产分发、双官方图表插件与 `v0.1.0` 发布（已完成）**：
  - 已落地 `registry.json`（`0.1` 原子 `items[]`）与 `os.tmpdir()` 暂存原子 `add`（4 类寻址、传递 `requires.components` 与 `defaultTheme`、全量静态安全门禁）、`update`（保护 `customized`）、`remove`、`assets eject`、无时间戳 `lock.json` 与 `registries` 命名空间映射。
  - 已落地 `@lion-report/plugin-vega` 与 `@lion-report/plugin-graphviz`（`codeBlock` 插槽 + `validate?()` 预检对齐 + CJK 安全留白 + Guard/CSP 校验，0 `.node` 二进制）。
  - 已随包内置静态 `skills/lion-report/SKILL.md`，建成自证双语 Showcase（`examples/showcase/`）并完成三包 `pack:verify` 与 E2E `npx` 验收。

## 3. 关键弃用与否决记录摘要

- **Astro 7 核心渲染器 / 手写 `node:http` SSE Dev Server / PostCSS 三件套**：均已在 M2 收敛为纯 Vanilla 单文件编译器 + Vite 8（`lion-report/vite`）+ Lightning CSS，兼顾离线零依赖产物与现代开发态 HMR。
- **组件 Shadow DOM / `remark-directive`（`:::`）/ Node `vm` 脚本过滤**：分别因阻断插槽排版继承、破坏标准 Markdown 可读性及缺乏真实安全边界被否决（详见 `D-01`、`D-05`）。
- **核心默认捆绑 ECharts / Marpit 第二解析器 / 全局配置回退 / 项目 `.lion-report/` 落盘生成指南**：分别因体积与 SSR 缺陷（[`charts-evaluation-2026-12.md`](research/evidence/charts-evaluation-2026-12.md)）、双管线分裂、破坏跨机逐字节确定性及污染用户工作区被剔除。

## 4. Post-Demo 演进方向（`v0.2` → `v1.0`）

- **`v0.2`**：`@lion-report/plugin-slides` 实验版与 `S-04` 规格（统一 MDAST `---` 分页 + ISA407 压缩基准）；L2 运行时 JS 静态 AST 能力门禁研究（`R-03`、`manifest 0.2`）；评估多资产 `registry.json#bundles[]`、上游漂移检查与静态社区索引（`assets search`）；可选插件 `@lion-report/plugin-{shiki-full,echarts}`。
- **`v0.3+`**：按真实复用需求评估独立 `layout` 资产抽离，扩展可选媒体压缩/PDF/Mermaid/设计令牌桥接插件、社区 `locales/<bcp47>.json` 词典包及第三方框架静态 SSR 契约测试套件。
- **`v1.0`**：冻结 `manifest 1.0`、`tokenContract 1.0`、CLI `--json` envelope 与 5 大 Cordis 插槽 SemVer 契约；评估 L5 生成式 UI 协议静态投影（`AG-UI` 维持明确不支持）。

## 5. 长期工程防线

1. **Cordis 4 RC 变动隔离**：`package.json` 精确锁版本，同时保留零 Cordis 依赖的 `src/bin/vanilla.ts` 与 `src/core/` 纯 Vanilla 边界。
2. **无头环境 CJK 图表防裁切**：图表插件统一固化默认安全 `margin`/padding 与包含中英文混排标签的 SVG 回归测试。
3. **社区资产四层纵深防御**：`add` 临时目录全量静态审查原子拒绝 → `check`/`build` 强扫磁盘真实字节 → `parse5` + `lightningcss` Guard 终审 → 浏览器 `<meta>` CSP 强制断网。
4. **外部贡献者零治理工具门槛**：本机无 `reactor` 二进制亦可正常跑全套测试与构建，图谱闭环门禁由 CI 统一护航。
