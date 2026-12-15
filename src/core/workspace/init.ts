import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { lookupAssetByRef, resolveAssetCatalog } from "../assets/index.ts";
import { errnoStyleCode } from "../build/fs-utils.ts";
import { loadUserCliPrefs } from "../config/loader.ts";
import { LionReportError } from "../errors.ts";
import { DEFAULT_REPORT_LANG, canonicalizeBcp47 } from "../i18n/index.ts";
import { buildProjectShowcaseBundle, materializeShowcaseFiles } from "../showcase/index.ts";
import type { ReportLang } from "../types.ts";

export type InitTemplateName = "brief" | "research";

export interface InitReportWorkspaceOptions {
  readonly targetDir?: string | undefined;
  readonly template?: InitTemplateName | undefined;
  readonly lang?: ReportLang | undefined;
  readonly force?: boolean | undefined;
  readonly userConfigDir?: string | undefined;
  readonly builtinAssetsDir?: string | undefined;
}

export interface InitReportWorkspaceResult {
  readonly targetDir: string;
  readonly reportPath: string;
  readonly configPath: string;
  readonly guideZhPath: string;
  readonly guideEnPath: string;
  readonly showcaseSvgPath: string;
  readonly template: InitTemplateName;
  readonly lang: ReportLang;
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (errnoStyleCode(error) === "ENOENT") return false;
    throw new LionReportError({
      code: "init-io-failed",
      exitCode: 3,
      message: `Cannot inspect target path ${path}: ${error instanceof Error ? error.message : String(error)}`,
      diagnostics: [
        { severity: "error", code: "init-io-failed", message: String(error), file: path },
      ],
    });
  }
}

function sampleReportMdx(template: string, lang: ReportLang): string {
  const isZh = lang === "zh" || lang.startsWith("zh-");
  if (!isZh) {
    return `---
title: "Sample Report"
subtitle: "Scaffolded by lion-report init"
lang: ${lang}
template: ${template}
summary: "Minimal valid report exercising Frontmatter, Callout, and KpiGrid primitives."
---

## Overview

<Callout tone="info" title="Getting started">Edit report.mdx and run \`lion-report dev report.mdx\` for live preview, or inspect the auto-generated full-feature guide in \`.lion-report/guide.en.mdx\`.</Callout>

<KpiGrid columns={2} items={[{ label: "Primitives", value: "7", tone: "success" }, { label: "Status", value: "Ready", tone: "neutral" }]} />

## Next Steps

- Open \`lion-report dev report.mdx\` and use the Dev Workbench to toggle between your report and the Master Guide.
- Customize theme and template settings in \`.lion-report/config.json\`.
`;
  }
  return `---
title: "示例报告"
subtitle: "由 lion-report init 生成"
lang: ${lang}
template: ${template}
summary: "包含 Frontmatter、Callout 与 KpiGrid 原语的最小可用报告示例。"
---

## 概览

<Callout tone="info" title="开始编写">编辑 report.mdx 并运行 \`lion-report dev report.mdx\` 实时热更新预览；完整原语用法与基准母版已自动生成于 \`.lion-report/guide.zh.mdx\`。</Callout>

<KpiGrid columns={2} items={[{ label: "内置原语", value: "7", tone: "success" }, { label: "状态", value: "就绪", tone: "neutral" }]} />

## 下一步

- 运行 \`lion-report dev report.mdx\`，通过页面底部 Dev Workbench 随时切换主题、模板、语言及「当前报告 ↔ 全量母版指南」。
- 在 \`.lion-report/config.json\` 中调整默认主题与模板。
`;
}

export async function initReportWorkspace(
  options: InitReportWorkspaceOptions = {},
): Promise<InitReportWorkspaceResult> {
  const targetDir = resolve(options.targetDir ?? process.cwd());
  const userPrefs =
    options.userConfigDir !== undefined ? await loadUserCliPrefs(options.userConfigDir) : undefined;
  const template: InitTemplateName =
    options.template ?? (userPrefs?.init?.template === "research" ? "research" : "brief");
  const lang: ReportLang = canonicalizeBcp47(
    options.lang ?? userPrefs?.init?.lang ?? DEFAULT_REPORT_LANG,
  );
  const theme = userPrefs?.init?.theme ?? "editorial";
  const force = options.force ?? false;

  const reportPath = join(targetDir, "report.mdx");
  const configDir = join(targetDir, ".lion-report");
  const configPath = join(configDir, "config.json");

  if (!force) {
    for (const candidate of [reportPath, configPath]) {
      if (await fileExists(candidate)) {
        const message = `Target file already exists: ${candidate}`;
        throw new LionReportError({
          code: "init-target-exists",
          exitCode: 2,
          message,
          hint: "Pass --force to overwrite existing scaffold files.",
          diagnostics: [
            { severity: "error", code: "init-target-exists", message, file: candidate },
          ],
        });
      }
    }
  }

  let initialMdx = sampleReportMdx(template, lang);
  if (!(lang === "zh" || lang.startsWith("zh-"))) {
    try {
      const assets = await resolveAssetCatalog({
        projectRoot: targetDir,
        builtinAssetsDir: options.builtinAssetsDir,
      });
      const tplAsset = lookupAssetByRef(assets.templates, template, "template");
      if (tplAsset !== undefined && tplAsset.files.includes("starter.mdx")) {
        const rawStarter = await readFile(join(tplAsset.dirPath, "starter.mdx"), "utf8");
        initialMdx =
          lang === "en" ? rawStarter : rawStarter.replace(/^lang:\s*en\s*$/m, `lang: ${lang}`);
      }
    } catch {
      // Fall back cleanly to built-in sample MDX when custom builtinAssetsDir lacks starter.mdx.
    }
  }

  await mkdir(configDir, { recursive: true });
  await writeFile(reportPath, initialMdx, "utf8");
  const configJson = `${JSON.stringify(
    {
      schemaVersion: "0.1",
      root: true,
      defaults: { lang, template, theme },
    },
    null,
    2,
  )}\n`;
  await writeFile(configPath, configJson, "utf8");

  const showcaseBundle = await buildProjectShowcaseBundle({
    projectRoot: targetDir,
    builtinAssetsDir: options.builtinAssetsDir,
    template,
    theme,
  });
  const guidePaths = await materializeShowcaseFiles(configDir, showcaseBundle);

  return {
    targetDir,
    reportPath,
    configPath,
    guideZhPath: guidePaths.guideZhPath,
    guideEnPath: guidePaths.guideEnPath,
    showcaseSvgPath: guidePaths.showcaseSvgPath,
    template,
    lang,
  };
}
