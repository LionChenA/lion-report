# `lion-report` 开源 Demo `0.1` 及后续开发路线图

> **状态：已确认（2026-12-13），M0（`R-02` 实测与 `D-05`/`P-01`/`D-02`/`D-03` 契约升格）已完成，进入 M1–M3 施工态。**
> 本文档为不受 `git-reactor`（本项目采用的 Git 原生渐进式文档治理工具）强制门禁约束的路线图总览文档（未标注 `reactor: true`）。全部规范级架构决议均锚定在受治理决策节点 [`docs/decisions/D-05`](decisions/D-05-oss-asset-model-trust-and-hermetic-project.md) 与 [`docs/decisions/D-04`](decisions/D-04-slides-compression-and-plugin-layering.md)，原始调研数据见 [`docs/research/evidence/infra-landscape-2026-12.md`](research/evidence/infra-landscape-2026-12.md) 与 [`docs/research/evidence/charts-evaluation-2026-12.md`](research/evidence/charts-evaluation-2026-12.md)，阶段实施跟踪单见 [`docs/issues/I-02`](issues/I-02-oss-v01-implementation-plan.md)。

---

## 1. 背景与定位演进

### 1.1 我们站在哪里（Demo v0 已落地基线）

当前仓库的内部验证版（Demo v0）已经完成了核心闭环验证：三个规格节点 [`S-01`](specs/S-01-l4-catalog-and-safe-mdx-gate.md)（L4 7 原语目录与 Safe MDX 零执行语法树门禁）、[`S-02`](specs/S-02-l1-themes-templates-bilingual-assets.md)（L1 设计令牌、双语合并、本地媒体内联与资产解析）和 [`S-03`](specs/S-03-core-shell-cli-pipeline-playground.md)（7 条命令的 CLI、Astro 7 构建管线、单文件 Guard 与 Dev Toolbar Workbench）均已进入 `lattice`（规格与真实源码文件锚定对齐的阶段）。

### 1.2 为什么要做开源重构（从“单人工具”到“开源资产生态”）

Demo v0 是按“单人自用”设计的，面向公开发布和后续社区资产分享时暴露出四类结构性矛盾：

1. **分发与安装体积过重**：现有构建层依赖 Astro 7 + Vite + Rolldown + Sharp 等整条前端链（本机 `node_modules/.pnpm` 实测约 80MB+ 且含平台原生二进制），而我们的单文件硬约束已经禁用了框架水合孤岛（islands）和模块化脚本，Astro 的主要价值被约束清零，反而带来了大量绕行代码与跨平台安装风险。
2. **安全边界倒挂**：Safe MDX 门禁只拦住了文档作者的输入，却允许主题之外的组件/模板以 `.astro` 文件形式在构建期执行任意 Node.js 代码；一旦开放社区分享，就等于默认执行陌生人的构建期代码。同时现有 Guard 只扫静态 HTML 标记，拦不住内联脚本在浏览器运行时调用 `fetch()` 发起外联。
3. **跨机器构建不够封闭**：原有配置与资产解析读取 `~/.config/lion-report/` 全局目录，同一份 Markdown 在不同机器上会编出不同结果；语言字段写死为 `zh | en`，且 Agent 技能路径绑定在个人约定 `~/.agents/packages/lion-report/`。
4. **Report 与 Slides 双轨节奏冲突**：`feat/slides` 分支上的 `lion-slide` 合并工作（[`D-04`](decisions/D-04-slides-compression-and-plugin-layering.md)）引入了 `echarts`、`satori`、`@office-kit/pptx` 和仅限 macOS 的 Swift 脚本，若与 Report 混在同一个发布包里，既拖垮 Report 首次安装体验，又与 [`P-01`](premises/P-01-context-and-boundaries.md) 的边界冲突。

**双轨发布策略（已拍板）**：**Report 作为唯一对外发布核心包先行推出 Demo `0.1`**（配合干净 pnpm workspace 承载 M3 两个可选图表插件）；`lion-slide` 原型已独立封存在 `feat/slides` 分支（`v0.1` 锁文件与三平台 CI 零 Slides 重依赖），后续在 `v0.2` 迁入 `packages/slides` 作为实验插件正式发布。

**治理边界说明**：M0 已完成（`R-02` 实测关闭 `T-07`、`D-05` 升格 `stone`、`P-01`/`D-02`/`D-03` 已修订同步）；在 M2 代码迁移完成前，既有 `lattice` 规格 `S-01`–`S-03` **保持与当前磁盘 Demo v0 源码对齐**，待 M2 落地后一次性重锚定。

---

## 2. 开源 Demo `0.1` 目标架构总览（`D-05` 全部 6 条决议定稿）

### 2.1 选型总原则：核心精简、外部开放、兼容格式、不兼容实现

- **核心 100% 纯 JavaScript，零原生二进制**：保证 `npx` 在 macOS、Linux（含 Alpine musl）和 Windows 上安装不失败。
- **对外只承诺标准格式与开放协议**：CommonMark / GFM / 受控 MDX、WHATWG HTML / 标准 CSS / Light DOM Custom Element（轻量原生自定义元素，不套 Shadow DOM 以免割断 Markdown 插槽排版继承）、JSON Schema Draft 2020-12、Liquid 模板语法、`DESIGN.md`（`@google/design.md` 设计令牌规范）、BCP-47（国际标准语言标签，如 `en`、`zh-CN`、`ja`）、CSP（Content Security Policy，浏览器强制内容安全策略）。第三方库类型永不泄漏进公开契约。

### 2.2 核心 6 层纯 JS 依赖栈与内建展示闸口

| 核心层 | 职责 | 内部实现（纯 JS） | 对外格式契约 |
|---|---|---|---|
| **1. 文档解析与门禁** | `.md`/`.mdx` 解析、GFM、Frontmatter、数学公式节点、零执行 AST 门禁、带行列号报错；**Report 与未来 HTML Slides 全仓统一此管线** | `unified` + `remark-parse` + `remark-gfm` + `remark-frontmatter` + `remark-math` + `remark-mdx` + `remark-rehype` + `vfile` | CommonMark / GFM / 受控 MDX / MDAST（`---` 分页） |
| **2. 组件与模板展开** | 声明式渲染与纯函数过滤器“安全 API” | `liquidjs`（4 点锁死：`strictVariables`、`strictFilters`、`ownPropertyOnly`、`outputEscape: "escape"`，禁用 `raw` 与 `include`/`render`/`layout` 文件标签，核心专用 `{% slot %}` / `{% region %}`） | Liquid 受限静态子集 |
| **3. 令牌与配置** | 解析 `DESIGN.md`、`config.json`、`manifest.json`、`lock.json` | `yaml` | YAML 1.2 / `DESIGN.md` |
| **4. 契约校验** | 内置与社区组件 Props 统一校验、`catalog` 导出 | `zod`（配置与内置派生）+ `ajv`（组件运行时统一校验 `schema.json`） | JSON Schema Draft 2020-12 |
| **5. 样式处理与安全扫描** | 拦截 `@import` 与外链 `url()`、组件选择器自动作用域（`<lr-*>`）、确定性合并 | `postcss` + `postcss-value-parser` + `postcss-selector-parser` | 标准 CSS |
| **6. 组装、Guard、Dev 与运行壳** | HTML 组装、CSP SHA-256 计算、`parse5` 终审、Dev 预览、CLI 与插件总线 | `hastscript` + `hast-util-to-html` + `parse5`；`cordis` + `@cordisjs/cli`（精确锁版本，保留 `src/bin/vanilla.ts` 逃生舱）；Node 24 原生 `node:http`/`fs.watch`/`fetch`/`crypto` | WHATWG HTML / CSP / CLI `--json` envelope |

**核心内建展示能力（方案 A，须同时满足 4 条准入闸口：AI 报告通用刚需、100% 确定性纯 JS、文档级懒加载且未用时 0ms/0B、项目 `features.*` 配置可彻底关闭清除）**：
- **代码高亮**：`shiki/core` + 纯 JS 正则引擎 + 25 种高频 `@shikijs/langs-precompiled` 预编译语言（`ts`, `tsx`, `js`, `jsx`, `json`, `yaml`, `toml`, `markdown`, `mdx`, `bash`, `shell`, `python`, `rust`, `go`, `java`, `c`, `cpp`, `sql`, `html`, `css`, `dockerfile`, `diff`, `graphql`, `regex`, `xml`）与 2 套明暗主题（核心增量 ~1–1.5MB）；清单外语言优雅降级为纯文本 `<pre><code>` 并给出安装 `@lion-report/plugin-shiki-full` 的非阻断提示。
- **LaTeX 数学公式**：`katex` 默认 `output: "htmlAndMathml"`，仅当文档含公式时按需全量内联 20 个 `.woff2` base64 字体（~338KB base64；不含公式 0 字节），支持配置切至零字体 `"mathml"` 或 `false` 关闭。

### 2.3 双物种外部扩展模型

| 物种 | 解决什么问题 | 信任级别与安全机制 | 分发与版本管理 |
|---|---|---|---|
| **物种 1：分享资产（Shareable Assets）** | 改变“长什么样”（主题、组件、模板） | **纯数据、零构建期代码**；严格固定文件名白名单（禁一切 `.js`/`.ts`）；`liquidjs` 沙箱；仅开放 L1 内置行为声明；PostCSS 作用域与 URL 扫描；整包原子拒绝 | 社区 GitHub 仓根目录 `registry.json`（`0.1`，支持原子项与多资产 `bundles[]`）→ `lion-report add` 拷贝进 `.lion-report/` 并提交进项目 Git + 无时间戳 `lock.json` 三态模型（`synced` / `customized` / `local`） |
| **物种 2：能力插件（Capability Plugins）** | 增加“能干什么活”（可视化图表、全量高亮、CSS 压缩、Slides、社区框架静态 SSR） | **显式信任的构建期代码**；必须在项目 `.lion-report/config.json` 显式声明并在 `package.json` 锁版本（禁止全局扫描自动加载）；只能挂载 5 个标准格式插槽（`codeBlock`、`math`/静态语法、`assetPack`/`staticComponent`、`styleOptimizer`/`mediaOptimizer`、CLI `command`）；**输出无条件过 Single-File Guard 与 CSP** | `pnpm add` 标准 npm 包分发；Demo `0.1` 随仓发布两个官方轻量插件：`@lion-report/plugin-vega`（`vega-lite` + `vega`，~9.23MB）与 `@lion-report/plugin-graphviz`（`@viz-js/viz`，4.77MB 零依赖 WASM） |

### 2.4 三类资产组合关系与安全/确定性底线

- **三类资产组合 DAG**（`manifest.json` `schemaVersion: "0.1"`，统一取消冗余路径字段，改用约定固定文件名 + 严格文件白名单）：
  - **Theme（主题）**：必需 `manifest.json`、`DESIGN.md`；可选 `theme.css`、`README.md`、`LICENSE`、`preview.png`。纯 CSS 视觉层，正交可换肤。
  - **Component（组件）**：每个本地目录 1 个原子组件；必需 `manifest.json`、`template.liquid`、`schema.json`；可选 `style.css`、`README.md`、`LICENSE`、`preview.png`。挂载为 Light DOM `<lr-*>` 自定义元素，PostCSS 自动作用域并禁止 `html`/`body`/`:root`。现有 7 个内置组件 100% 同构重写，零核心特权路径。
  - **Template（页面模板）**：面向场景需求的组合体；必需 `manifest.json`、`layout.liquid`（可直接调用声明依赖的组件）、`style.css`；可选 `print.css`、`starter.mdx`（供 `init --template` 直接生成）、`README.md`、`LICENSE`、`preview.png`。在 `manifest.json` 中通过 `requires.components` 与可选 `defaultTheme` 显式建立与组件、主题的组合关系。现有 2 套内置模板 100% 同构重写。
- **运行时 JS 与浏览器强制 CSP（L1 开放，L2 延后至 `0.2+`）**：
  - 遵循原生 HTML/CSS 优先闸口（`<details>`、`popover`、`<dialog>`、`:has()`、`overflow-x: auto`），在仓库开发与用户 `dev` 模式共同绑定 [`GoogleChrome/modern-web-guidance-src`](https://github.com/GoogleChrome/modern-web-guidance-src)。
  - Demo `0.1` 精确内置 5 个按需去重内联的 L1 行为：`theme-toggle`、`lang-toggle`、`copy-code`、`tabs`、`sort-table`（`esbuild` 仅作 `devDependency` 在发版期预打包）。
  - 强制在每份单文件 `<head>` 顶部注入 `<meta http-equiv="Content-Security-Policy">`：`default-src 'none'; connect-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; script-src <'none' | 'sha256-...'>; base-uri 'none'; form-action 'none'; object-src 'none';`。
  - **入口链接 vs 嵌入资源分离**：可点击导航 `<a href>` 显式放行 `https:`、`http:`、`mailto:`、`file:`、相对路径、`#anchors` 及本地桌面协议（`vscode:`、`obsidian:` 等），严禁 `javascript:`、`vbscript:`、`data:`；一切嵌入资源（`<img>`、`<script>`、`<link>`、`<iframe>`）严守 `data:`-only，CSS 与内联 `<svg>` 样式/呈现属性中的 `url()` 仅放行 `data:image/...`、按需 KaTeX `data:font/woff2;base64,...` 及同文档片段引用 `url(#...)`。
- **封闭配置、本地客制化与全交互面多语言**：
  - `.lion-report/config.json` 存在即隐含 `"root": true`（仅显式 `"root": false` 放行向上查找），无项目配置的单文件构建亦不读全局构建键；`~/.config/lion-report/config.json` 仅存非构建偏好（`dev.open`、`dev.port`、`uiLang`）与 `init` 种子。
  - 配置收敛为 3 层，资产解析器收敛为 4 层；`engines` 不匹配退出码 `2`（仅 `--ignore-engines` 降级警告）。
  - 支持一等本地模改：`synced` / `customized` / `local` 三态由磁盘哈希与无时间戳 `lock.json` 自动推导；日常 `check`/`build` 零噪音放行且始终对实际磁盘字节跑完整安全门禁，`<meta name="lion-report-assets">` 为模改资产追加 `+local` 标记，`update` 绝不静默覆盖；支持 `assets eject <id>`（配合可选 `derivedFrom`）与 `check --verify-upstream`；跨项目复用的客制化走 fork 社区仓独立分支（`add owner/repo/item#custom-branch`），严禁 `.lion-report/` 内部嵌套 `.git`。
  - 全量迁移至 BCP-47（开源内置默认 `"en"`）；全产品 3 个交互面（成品 HTML 铬件与 L1 文案、Dev Workbench、CLI 终端提示）共用扁平 JSON 词典 `locales/<bcp47>.json`（`0.1` 内置 `en` 与 `zh`，社区零代码 PR 扩展），成品文案严格绑定文档 `lang` 绝不读取终端 `uiLang`。

### 2.5 关键被否决方案与理由（避免后续重复论证）

| 被否决方案 | 否决理由 |
|---|---|
| 保留 Astro 作为核心渲染器 | 分享资产禁构建期代码 + Guard 禁 islands 后只剩静态 SSR，保留它却要长期背负 ~80MB 依赖与两套组件格式；框架静态 SSR 应由社区维护的 Cordis 插件承接。 |
| 核心采用 Lightning CSS | 依赖 ~8.2MB 平台原生二进制（`lightningcss-wasm` 更达 15.5MB），存在跨平台 `npx` 安装失败风险；核心 CSS 只需安全扫描、作用域与合并，纯 JS PostCSS 三件套 <0.5MB 即可覆盖。 |
| 核心组件引擎选用 `@11ty/webc` | 实证调研（`infra-landscape-2026-12.md`）显示其周下载仅 ~5k、仍处 `0.x` 且 Context7 未收录，成熟度撑不起核心依赖，降级为设计参考。 |
| 组件默认套 Shadow DOM | Shadow DOM 会隔断全局排版样式，导致 `<Callout>` 等组件插槽里的 Markdown 标题、表格、代码块丢失主题排版；改用 Light DOM `<lr-*>` + PostCSS 作用域。 |
| Demo `0.1` 默认统计图选用 ECharts 或 Observable Plot | 一手实证（`charts-evaluation-2026-12.md`）：`echarts@6.1.0` 即使启用 `echarts/core` 仍需 ~60.3MB npm 安装体积、Node SSR 开启 ARIA 直接抛出 `TypeError` 崩溃（`echarts#19191`）、且强依赖 JS `formatter` 回调破坏纯 JSON；`@observablehq/plot` 原生为 JS API + 虚拟 DOM 而非纯 JSON。 |
| 引入 `markdown-it` / Marpit 作为第二套解析器 | 导致 Report 与 Slides 维护两套 Markdown 解析器与两套安全门禁；全仓统一到 `unified`/MDAST 可共享全部原语、高亮、公式与 Guard。 |
| 运行时过滤任意社区 JS（Node `vm` / API 黑名单） | Node `vm` 官方明示非安全边界，JS 黑名单过滤历史上反复被逃逸；改为分期演进（`0.1` 仅 L1 声明，`0.2+` 专项研究 L2 静态 AST 能力白名单 + CSP）。 |
| Demo `0.1` 自建中心 Registry 服务或嵌套 `.git` 子仓 | 中心服务过早增加运维成本，先在配置预留 `registries` 命名空间映射接缝；`.lion-report/` 内嵌套 `.git` 会破坏外层项目 Git 仓库。 |

---

## 3. Demo `0.1` 开源发布路线图（M0 → M3）

```text
M0 隔离实测 R-02 & 合同升格 (已完成: D-05 -> stone, 修订 P-01/D-02/D-03)
  │
  ├──▶ M1 干净 Workspace 底座 (packages/* 预留双图表插件, Slides 独立封存 feat/slides) & 开源基建 (CI / README / LICENSE / fixtures)
  │
  └──▶ M2 纯 JS Vanilla 内核重构 (unified+liquidjs+ajv+PostCSS+Shiki/KaTeX+L1+CSP+Guard+i18n+Dev)
          │
          └──▶ M3 分发系统 (registry/add/update/lock) + 官方双可视化插件 (Vega/Graphviz) + Skill + v0.1.0 发布
```

### M0 · 隔离实测探针 `R-02` 与合同升格（前置闸门，零源码改动）

- **目标**：在 `/tmp` 隔离工作区独立实证工单 07 的全部 7 项假设，用真实数据校准性能预算，将 `D-05` 升格为 `stone` 并修订上游合同。
- **7 项必测实证**：
  1. `unified` + `liquidjs` 4 点沙箱 + `ajv` + `postcss` 作用域 + `parse5` Guard 端到端产出 2x2 矩阵、双语 `--alt` 与打印单文件 HTML，与现有 Demo v0 产物视觉与结构对等。
  2. `@shikijs/langs-precompiled` + 纯 JS 引擎在 Node 24 下实测 TypeScript 首块耗时与内存（验证消除未预编译时 306–470ms 正则转译开销）。
  3. `katex` `htmlAndMathml`（内联 20 `woff2`）vs `mathml` 产物体积与离线多浏览器视觉对比。
  4. `<meta>` CSP（`connect-src 'none'`、`script-src 'sha256-...'`、`font-src data:`、`style-src 'unsafe-inline'`）在 `file://` 与 `http://localhost` 下的真实拦截效果，以及 `<a href="file:...">` / `vscode://...` 点击跳转实测。
  5. Node 24 原生 `node:http` + `fs.watch` + SSE Dev Server 启动、热刷延迟与无残留退出（含跨平台事件可靠性检查）。
  6. 干净目录 `npm`/`pnpm` 安装纯 JS 核心总解压体积与冷启动耗时（校准初始 CI 预算目标：核心安装 ≤ 25MB 零原生二进制；纯文 `check` ≤ 250ms、`build` ≤ 400ms；含 Shiki+KaTeX `build` ≤ 600ms）。
  7. `@lion-report/plugin-vega`（`vega#2940`）与 `@lion-report/plugin-graphviz`（WASM 零 Pango/fontconfig）在无头 Node 下的 **中英文（CJK）标签宽度与裁切实测**，定下默认安全留白/padding 参数。
- **产出与退出条件**：
  - 新增受治理节点 `docs/research/R-02-vanilla-pipeline-probe.md`（及 `docs/research/evidence/probe-02-report.md`）。
  - 关闭 `D-05` 唯一空洞 `T-07`，`D-05` 升格 `phase: stone`。
  - 修订 `P-01`（KaTeX 移入核心默认展示能力）、`D-02`、`D-03`，运行 `REACTOR_AGENT=1 git-reactor ack --all` 与 `check --cohesion` 0 错误通过。
- **回滚方案**：若任一关键实证不达标（例如 `fs.watch` 不可靠则增补 `chokidar`；WASM 中文裁切不可控则调整 Graphviz 插件策略），仅修订对应子项设计，零影响当前可工作的 Demo v0 代码。

### M1 · 干净 Workspace 底座与开源基础工程

- **目标**：在不带入任何 Slides 重依赖的前提下搭好承载核心包与可选插件的 pnpm workspace，同时补齐外部用户与贡献者所需的最小开源基础设施。
- **关键交付**：
  1. **干净 pnpm workspace 与分支解耦**：Report 保持根目录唯一公开核心主包，`packages/*` 承载 M3 两个可选图表插件（`packages/plugin-vega`、`packages/plugin-graphviz`）；`lion-slide` 原型（含 `echarts`、`satori`、`@office-kit/pptx`、`pdf2png.swift`）已独立提交封存在 `feat/slides` 分支，确保 `v0.1` 依赖树、锁文件与三平台 CI 零泄漏，待 `v0.2` 再迁入 `packages/slides`。
  2. **开源门面与合规**：补齐根目录 `README.md`（英文主文档 + 中文链接，5 分钟 `npx` 快速上手）、`LICENSE`（明确 SPDX 许可）、`CONTRIBUTING.md`、npm 包名与 `bin` 入口、Cordis 精确锁版本（无 `^`）、清理文档与脚本里所有私有路径假设（`$HOME/.agents/`、`~/agent-usage`）。
  3. **跨平台 CI 与验证语料**：GitHub Actions 跑通 `ubuntu` + `macos` + **`windows`** 三平台矩阵（单元测试、Guard E2E、双构建逐字节 SHA-256 确定性校验、核心安装体积与冷启动性能预算门禁、CI 代跑 `git-reactor check --cohesion` 使外部 PR 无需本机安装 `git-reactor`）；沉淀 `fixtures/` 标准测试语料（含中英双语、CJK 图表、公式、代码块、越权攻击用例）。
- **退出条件**：外部贡献者在任一操作系统 clone 仓库可直接跑通测试且不受私有钩子阻断；Report 主包依赖树中零 Slides 重依赖。

### M2 · 纯 JS Vanilla 内核重构、资产同构与封闭配置

- **目标**：将 Demo v0 代码库完整迁至 `D-05` 纯 JS Vanilla 架构，并同步更新 `S-01`、`S-02`、`S-03` 三个 `lattice` 规格与代码锚点。
- **关键交付**：
  1. **核心渲染管线去 Astro**：移除 `astro`、`@astrojs/mdx`、`src/renderer/astro/`；实现 `unified` → Safe MDX 门禁 → `liquidjs`（4 点沙箱 + `{% slot %}`/`{% region %}` + 白名单过滤器）→ `ajv` Draft 2020-12 统一校验 → PostCSS 安全扫描与 `<lr-*>` 作用域 → 组装单文件 HTML。
  2. **核心展示与安全闭环**：懒加载 Shiki（25 预编译语言 + 2 明暗主题 + 降级提示）、懒加载 KaTeX（按需全量 20 `woff2` + `mathml`/`false`）、`esbuild` 发版期预打包 5 个 L1 行为并按需去重内联、强制 `<meta>` CSP 注入、`parse5` + `postcss` Single-File Guard（含 `<a href>` 本地/桌面协议放行规则）。
  3. **内置资产 100% 同构重写**：7 个内置组件与 2 套模板（`brief`/`research`，含 `starter.mdx`、`requires.components`）全部改为 `manifest 0.1` + `.liquid` + `schema.json` + `.css`，删除核心特权渲染代码。
  4. **封闭配置、客制化基座与全交互面 i18n**：实现隐式 `root: true`、3 层配置 / 4 层 `AssetResolver`、`engines` 退出码 `2`、`--ignore-engines`、`lock.json` 三态识别、`<meta>` 溯源、BCP-47 迁移与 `locales/{en,zh}.json` 全交互面词典。
  5. **原生 Dev Server 与 Workbench**：实现 Node 24 `node:http` + `fs.watch` + SSE 热刷 + 独立 Shadow DOM Workbench 面板（零 Astro Dev Toolbar）。
  6. **规格再锚定**：更新 `S-01`、`S-02`、`S-03` 反映新源码结构与新 `anchors:`，`git-reactor check --cohesion` 与全部单测/E2E 全绿。
- **退出条件**：零 Astro 依赖；全部 E2E、双构建逐字节一致、跨平台 CI 与 `R-02` 校准后的性能预算全部通过。

### M3 · 资产分发系统、官方双可视化插件与 Demo `0.1` 公开发布

- **目标**：补齐社区资产生态的最后一块拼图，并发布第一个可供外部用户 `npx` 开箱体验的开源版本 `v0.1.0`。
- **关键交付**：
  1. **shadcn 式分发与全生命周期命令**：实现 `registry.json`（`0.1`，原子项 + 多资产 `bundles[]`）解析、4 类寻址（含独立客制化分支）、Node 原生 `fetch` 暂存原子 `add`（含传递 `requires.components`、全量静态审核、整包原子拒绝、`--dry-run`/`--diff`）、`update`（保护 `customized`）、`remove`（依赖保护）、`assets eject`、`check --verify-upstream`、以及项目配置 `registries` 命名空间映射接缝。
  2. **双官方第一方可视化插件**：发布 `@lion-report/plugin-vega`（`vega-lite` + `vega`，`DESIGN.md` 明暗映射、`v6.json` 校验、列名存在性预检、CJK 留白）与 `@lion-report/plugin-graphviz`（`@viz-js/viz` + `dot2svg` 主题属性与 CJK 留白），通过 Cordis `codeBlock` 插槽接入并全程过 Guard + CSP。
  3. **随包 Skill 与多 Agent 入口**：仓库内落盘 `skills/lion-report/SKILL.md` + `references/asset-authoring.md`（绑定 `GoogleChrome/modern-web-guidance-src`），提供纯 stdout `lion-report agent-guide`，彻底移除 `$HOME/.agents/` 写入。
  4. **自证画廊与发版**：用 `lion-report` 自身编译一套开源 Demo Showcase 单文件 HTML（含本文路线图报告、2x2 主题模板切换、中英双语、Shiki 代码高亮、KaTeX 公式、Vega-Lite 学术统计图、Graphviz 架构图、5 个 L1 行为），完成干净 `npx` 5 分钟上手验收，打 `v0.1.0` 发布。
- **退出条件**：外部陌生用户仅凭一条 `npx` 命令即可完成 `init → dev → add → check → build`，产出 100% 离线可开、CSP 强制保护的单文件 HTML。

---

## 4. Demo `0.1` 之后的中长期开发路线图（`v0.2` → `v1.0`）

### `v0.2` · Slides 实验发布 + L2 脚本专项研究 + 社区生态起步

1. **Slides 实验特性上线（[`D-04`](decisions/D-04-slides-compression-and-plugin-layering.md) 落地）**：
   - 修订 `P-01`（将 Slide presentation mode 从 Out of Scope 移入 Experimental），撰写并固化规范 `S-04`。
   - 基于全仓统一的 `unified` / MDAST（`---` 分页）实现跨平台纯 Node HTML Slides 渲染，作为 `@lion-report/plugin-slides` 挂入 CLI `command` 插槽（标明 experimental）；将仅限 macOS 的 Swift / PPTX 检查工具隔离为可选内部工具，保证 Linux/Windows CI 全绿。
   - 公开 ISA407 压缩质量基准（16 页、11/11 核心数据保留、0 禁用词）及压缩构建失败 lint。
2. **L2 自定义运行时 JS 专项研究（独立 `R-03` 节点，暂不盲目开放）**：
   - 调研并原型验证基于零依赖 `acorn` 的静态 AST 能力分析器（白名单 DOM/Storage/Clipboard API，禁 `eval`、`new Function`、动态 `import()`、全局计算属性访问 `window[x]` 与一切网络 API）。
   - 制定 `manifest` `schemaVersion: "0.2"` 的 `scripts[]` 声明契约与“任何未声明能力整包拒绝”机制。
   - 在 Chromium / Firefox / Safari 下完成 L2 注入脚本与 `<meta>` CSP SHA-256 的跨浏览器安全攻防测试。
3. **零服务端资产发现（Community Index）**：
   - 建立官方 GitHub 静态索引仓库（`index.json` + GitHub topic 约定的社区资产目录）并新增 `lion-report assets search`，仍不运维中心 Registry 服务器。
4. **第一方可选增强插件**：
   - `@lion-report/plugin-shiki-full`（全量 200+ 编程语言语法包）
   - `@lion-report/plugin-echarts`（商业 BI 图表插件，与 Slides 共享 `echarts` 依赖，明确文档说明纯 JSON 限制与 SSR 限制）
   - `@lion-report/plugin-lightningcss`（面向需要兼容旧浏览器降级或极致 CSS 压缩的团队，走 `styleOptimizer` 插槽）

### `v0.3` · 布局抽象演进、复杂展示插件与社区共建

1. **`layout` 独立资产类型评估**：仅当社区与内置模板出现明显的多模板共享骨架重复时，再将 `layout` 从 `Template` 中抽离为第 4 类资产（遵循按需演进，保持向后兼容）。
2. **复杂展示与工作流插件**：
   - `@lion-report/plugin-image-opt`（基于 `sharp` 走 `mediaOptimizer` 插槽，按需压缩/转码超限图片）
   - `@lion-report/plugin-pdf`（基于可选无头浏览器的高保真印刷 PDF 导出，走 CLI `command` 插槽）
   - `@lion-report/plugin-mermaid`（作为显式隔离重依赖的社区/可选插件，说明其浏览器布局前提）
   - `@lion-report/plugin-style-dictionary`（桥接 Figma / Style Dictionary 设计令牌导入为 `DESIGN.md`）
3. **多语种社区词典与第三方框架适配器规范**：
   - 开放 `locales/<bcp47>.json` 社区 PR 贡献模板与完整校验夹具（日、韩、法、德、西等语种零代码增量接入）。
   - 发布**社区维护的框架静态 SSR 适配器接口规范与模板仓库**（React / Vue / Svelte 经 Cordis `staticComponent` 插槽编译为同构静态 HTML + CSS + L1 行为，官方只维护契约测试套件、不维护具体框架实现）。

### `v1.0` · 稳定契约冻结

- 将 `manifest` `schemaVersion: "1.0"`、`tokenContract: "1.0"`、CLI `--json` envelope、5 个 Cordis 插件插槽与单文件 Guard/CSP 契约冻结并进入严格 SemVer 语义化版本承诺。
- 视生态成熟度评估 L5 Agent Generative UI 协议（`OpenUI` / `json-render` / `A2UI` / `MCP Apps`）的静态投影衔接；`AG-UI` 维持明确不支持。

---

## 5. 有待开发的新特性分类清单（Feature Backlog）

### A. Demo `0.1` 必做核心与基础设施特性（按依赖顺序）

| 编号 | 特性名称 | 所属阶段 | 归属层 | 前置依赖 | 关键验收标准 |
|---|---|---|---|---|---|
| **F-01** | `R-02` 纯 JS 渲染栈与 CJK/CSP 隔离实测探针 | M0 | `docs/research/R-02` | 无 | 7 项实测全通过，产出实测数据并校准 CI 性能预算 |
| **F-02** | 干净 pnpm workspace 底座与 `feat/slides` 分支解耦 | M1 | Repo Infra | F-01 | `v0.1` 依赖树与锁文件零 Slides 重依赖，`packages/*` 可承载可选插件 |
| **F-03** | 开源底座（根目录 README / LICENSE / 跨平台含 Windows CI / `fixtures/` / CI 代跑 reactor） | M1 | Repo Infra | F-02 | 三平台 CI 全绿，双构建逐字节 SHA-256 一致，预算门禁生效 |
| **F-04** | 纯 JS `unified` + 锁死 `liquidjs` 4 点沙箱 + `ajv` Draft 2020-12 渲染引擎 | M2 | `src/core` | F-01 | 零 Astro 依赖；禁用 `raw`/文件标签；未白名单过滤器硬拒绝 |
| **F-05** | PostCSS 安全扫描（`@import`/外链 `url()`）与 `<lr-*>` Light DOM 自动作用域 | M2 | `src/core` | F-04 | 组件内禁 `html`/`body`/`:root`；零原生二进制 |
| **F-06** | 方案 A 核心内建展示（懒加载 Shiki 25 预编译语言 + KaTeX 20 `woff2` 按需内联 + `features.*` 开关） | M2 | `src/core` | F-04, F-05 | 不用时 0ms/0B；支持 `mathml`/`false`；冷门语言优雅降级 |
| **F-07** | 5 个内置 L1 行为库（`esbuild` 预打包）+ 强制 `<meta>` CSP + `parse5` Guard 升级 | M2 | `src/core` | F-05, F-06 | 零行为输出 0 `<script>`；放行 `file:`/`vscode:` `<a href>`；嵌入严守 `data:` |
| **F-08** | 内置 7 组件与 2 模板 100% 同构重写（`manifest 0.1` + 固定文件名白名单 + `starter.mdx`） | M2 | `assets/` | F-04, F-05, F-07 | 零核心特权渲染路径；`init --template` 直接消费模板 `starter.mdx` |
| **F-09** | 隐式 `root: true` 封闭配置（3 层配置 / 4 层解析器 / `engines` 退出码 `2` / `<meta>` 溯源） | M2 | `src/core` | F-08 | 无全局构建态泄漏；跨环境双构建逐字节相等 |
| **F-10** | BCP-47 全量迁移与统一扁平 JSON 多语言词典（`locales/{en,zh}.json` 覆盖 3 交互面） | M2 | `src/core`, `locales/` | F-09 | 开源默认 `"en"`；成品文案与终端 `uiLang` 严格隔离；回退链可测 |
| **F-11** | Node 24 原生 `http/fs.watch/SSE` Dev Server 与 Shadow DOM Workbench 面板 | M2 | `src/core` | F-04, F-10 | 零 Astro Dev Toolbar；生产 `build()` 物理零残留 |
| **F-12** | Cordis 5 个标准格式插件插槽与精确锁版本 + `src/bin/vanilla.ts` 同步维护 | M2 | `src/cordis`, `src/bin` | F-04, F-07 | 插件输出无条件过 Guard 与 CSP；无全局自动扫描 |
| **F-13** | `registry.json`（`0.1`）与暂存原子 `add` / `update` / `remove` / `eject` / `check --verify-upstream` + `lock.json` 三态模型 | M3 | `src/core`, `src/cordis` | F-08, F-09 | 支持单资产/Bundle/fork 分支；整包原子拒绝；绝不静默覆盖 `customized` |
| **F-14** | 随包分发 `skills/lion-report/`（绑定 `modern-web-guidance-src`）+ 纯 stdout `lion-report agent-guide` | M3 | `skills/`, `src/cordis` | F-08, F-13 | 零 `$HOME/.agents/` 写入；速查卡与 schema 自动同步 |

### B. Demo `0.1` 随仓发布的第一方可视化插件

| 编号 | 插件包名 | 所属阶段 | 接入插槽 | 关键特性 |
|---|---|---|---|---|
| **P-01** | `@lion-report/plugin-vega` | M3 | `codeBlock`（`vega-lite`） | `vega-lite` + `vega`（~9.23MB）纯 Node `toSVG()`；`DESIGN.md` 明暗映射；官方 `v6.json` Schema 校验 + 列名存在性预检（补齐 `vega-lite#3576`）；CJK 留白 |
| **P-02** | `@lion-report/plugin-graphviz` | M3 | `codeBlock`（`dot`） | `@viz-js/viz`（4.77MB 零依赖 WASM）+ `@viz-js/dot2svg` 注入 `DESIGN.md` 现代样式与 CJK 安全 `margin` |

### C. `v0.2` 短期重点待开发特性

| 编号 | 特性名称 | 类型 | 说明与前置条件 |
|---|---|---|---|
| **N-01** | `@lion-report/plugin-slides` 实验版与 `S-04` 规格 | 插件 + 规格 | 修订 `P-01`，基于统一 `unified`/MDAST `---` 实现跨平台 HTML Slides 与压缩 lint，公开 ISA407 基准（隔离 macOS Swift 工具） |
| **N-02** | L2 自定义运行时 JS 专项研究（`R-03`）与 `manifest 0.2` | 研究 + 安全 | `acorn` 零依赖 AST 能力白名单分析器、`scripts[]` 声明模型、跨浏览器 `file://` CSP 攻防实测 |
| **N-03** | 静态社区资产目录索引与 `lion-report assets search` | 分发体验 | 零服务端 GitHub index JSON + topic 聚合，配合 `add` 闭环 |
| **N-04** | `@lion-report/plugin-shiki-full` | 官方插件 | 补全全量 200+ 预编译语言包，承接核心 25 语言之外的冷门语言 |
| **N-05** | `@lion-report/plugin-echarts` | 官方插件 | 复用 Slides 线依赖，服务商业 BI 看板（显式限定纯 JSON 子集与关闭 SSR ARIA 规避 `echarts#19191`） |
| **N-06** | `@lion-report/plugin-lightningcss` | 官方插件 | 走 `styleOptimizer` 插槽，为需兼容旧浏览器或极致压缩 CSS 的团队提供可选 Rust 编译器 |
| **N-07** | 新 L1 行为按需扩充（如 `toc-highlight` 滚动目录高亮） | 核心 L1 | 须先过“原生 HTML/CSS 优先”闸口（`scroll-driven animations` 等无法覆盖时才准入） |

### D. `v0.3+` 远期探索与社区共建特性

| 编号 | 特性名称 | 类型 | 说明 |
|---|---|---|---|
| **N-08** | 独立第 4 类资产 `layout` 抽离评估 | 资产模型 | 当多模板骨架明显重复时从 `Template` 中抽离，保持兼容 |
| **N-09** | `@lion-report/plugin-image-opt`（`sharp` 图片转码压缩） | 可选插件 | 走 `mediaOptimizer` 插槽，解决大图超限与自动化 WebP 瘦身 |
| **N-10** | `@lion-report/plugin-pdf`（印刷级静态 PDF 导出） | 可选插件 | 走 CLI `command` 插槽，配合 `@media print` 输出高保真 PDF |
| **N-11** | `@lion-report/plugin-mermaid` & `style-dictionary` 桥接 | 可选插件 | Mermaid 隔离重依赖与浏览器前提；Style Dictionary 打通 Figma 令牌到 `DESIGN.md` |
| **N-12** | 社区多语种词典扩展（`ja`/`ko`/`fr`/`de` 等） | 社区贡献 | 只需提交单个 `locales/<bcp47>.json` + 测试夹具，零代码改动 |
| **N-13** | 社区维护的 React / Vue / Svelte 静态 SSR 适配器规范与模板仓 | 社区插件 | 官方只提供 `staticComponent` 契约测试套件，具体框架适配器由社区维护 |
| **N-14** | L5 Agent Generative UI 协议静态投影评估（`v1.0+`） | 架构演进 | 评估 `OpenUI` / `json-render` / `A2UI` / `MCP Apps` 衔接；`AG-UI` 持续明确不支持 |

---

## 6. 关键风险与回滚防线

1. **`R-02` 实测不达标风险**：由于 `R-02` 在 `/tmp` 隔离目录先于任何代码改动执行，若实测暴露瓶颈（如 `fs.watch` 跨平台丢事件或某核心依赖体积超标），可在 M0 阶段零成本局部替换或微调预算，绝不污染 `src/`。
2. **Cordis 4 RC 上游破坏性变更风险**：通过 `package.json` 精确锁版本（禁 `^`）与保留零 Cordis 的 `src/bin/vanilla.ts` 逃生舱双保险兜底，确保上游变动时核心编译链仍可用。
3. **无头 Node / WASM 下中文（CJK）图表文字裁切风险**：`vega#2940` 与 `@viz-js/viz` 零 Pango/fontconfig 已从机理上确认存在宽度估算偏差，已列为 `R-02` 必测项 #7，并在插件层通过默认 `margin`/padding 与视觉回归测试固化兜底。
4. **社区资产供应链攻击风险**：通过 4 层纵深防御锁死——`add` 阶段先在 `os.tmpdir()` 跑完白名单 + LiquidJS 沙箱 + PostCSS 扫描后整包原子拒绝；日常 `check`/`build` 始终校验实际磁盘字节（即使本地模改亦不可绕过）；输出端由 `parse5` Guard 终审；浏览器端由强制 `<meta>` CSP 断网锁死。
5. **`git-reactor` 对外部贡献者的高门槛风险**：仓库级 `.git/hooks/` 对本机无 `git-reactor` 二进制的外部贡献者不可强绑，M1 阶段由 GitHub Actions CI 统一代跑 `REACTOR_AGENT=1 git-reactor check --cohesion`，本机 hook 对外部贡献者保持可选。
