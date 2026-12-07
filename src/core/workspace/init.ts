import { mkdir, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { errnoStyleCode } from "../build/fs-utils.ts";
import { LionReportError } from "../errors.ts";
import type { ReportLang } from "../types.ts";

export type InitTemplateName = "brief" | "research";

export interface InitReportWorkspaceOptions {
  readonly targetDir?: string | undefined;
  readonly template?: InitTemplateName | undefined;
  readonly lang?: ReportLang | undefined;
  readonly force?: boolean | undefined;
}

export interface InitReportWorkspaceResult {
  readonly targetDir: string;
  readonly reportPath: string;
  readonly configPath: string;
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

function sampleReportMdx(template: InitTemplateName, lang: ReportLang): string {
  if (lang === "en") {
    return `---
title: "Sample Report"
subtitle: "Scaffolded by lion-report init"
lang: en
template: ${template}
summary: "Minimal valid report exercising Frontmatter, Callout, and KpiGrid primitives."
---

## Overview

<Callout tone="info" title="Getting started">Edit report.mdx and run \`lion-report check report.mdx\` or \`lion-report build report.mdx\`.</Callout>

<KpiGrid columns={2} items={[{ label: "Primitives", value: "2", tone: "success" }, { label: "Status", value: "Ready", tone: "neutral" }]} />

## Next Steps

- Customize theme and template settings in \`.lion-report/config.json\`.
- Run \`lion-report catalog --prompt\` to inspect all available primitives.
`;
  }
  return `---
title: "示例报告"
subtitle: "由 lion-report init 生成"
lang: zh
template: ${template}
summary: "包含 Frontmatter、Callout 与 KpiGrid 原语的最小可用报告示例。"
---

## 概览

<Callout tone="info" title="开始编写">编辑 report.mdx 后执行 \`lion-report check report.mdx\` 或 \`lion-report build report.mdx\`。</Callout>

<KpiGrid columns={2} items={[{ label: "已启用原语", value: "2", tone: "success" }, { label: "状态", value: "就绪", tone: "neutral" }]} />

## 下一步

- 在 \`.lion-report/config.json\` 中调整默认主题与模板。
- 运行 \`lion-report catalog --prompt\` 查看全部可用原语契约。
`;
}

export async function initReportWorkspace(
  options: InitReportWorkspaceOptions = {},
): Promise<InitReportWorkspaceResult> {
  const targetDir = resolve(options.targetDir ?? process.cwd());
  const template: InitTemplateName = options.template ?? "brief";
  const lang: ReportLang = options.lang ?? "zh";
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

  await mkdir(configDir, { recursive: true });
  await writeFile(reportPath, sampleReportMdx(template, lang), "utf8");
  const configJson = `${JSON.stringify({ defaults: { lang, template, theme: "editorial" } }, null, 2)}\n`;
  await writeFile(configPath, configJson, "utf8");

  return { targetDir, reportPath, configPath, template, lang };
}
