import { describe, expect, it } from "vitest";
import { validateBilingualPair } from "../../src/core/bilingual/pair.ts";
import { extractTocEntries, slugifyHeading } from "../../src/core/bilingual/toc.ts";
import { parseBody } from "../../src/core/gate/index.ts";

const parseMd = (md: string) => parseBody(md, { mode: "md" });
import { DEFAULT_REPORT_CONFIG } from "../../src/core/config/schema.ts";
import { LionReportError } from "../../src/core/errors.ts";
import type { ReportConfig } from "../../src/core/types.ts";

const CONFIG: ReportConfig = {
  ...DEFAULT_REPORT_CONFIG,
  defaults: { ...DEFAULT_REPORT_CONFIG.defaults, theme: "technical", template: "research" },
  explicitThemeConfigured: true,
};

function expectLionError(run: () => unknown, code: string, exitCode: 1 | 2): void {
  try {
    run();
  } catch (error) {
    if (!(error instanceof LionReportError)) throw error;
    expect(error.code).toBe(code);
    expect(error.exitCode).toBe(exitCode);
    return;
  }
  expect.fail(`expected LionReportError ${code}`);
}

describe("validateBilingualPair", () => {
  it("resolves arbitrary distinct BCP-47 pairs (zh/en, ja/en-US) and shares template & theme", () => {
    expect(
      validateBilingualPair(
        { title: "报告", lang: "zh" },
        { title: "Report", lang: "en" },
        { config: CONFIG },
      ),
    ).toEqual({
      lang: "zh",
      altLang: "en",
      template: "research",
      theme: "technical",
    });

    expect(
      validateBilingualPair(
        { title: "四半期レポート", lang: "ja" },
        { title: "Quarterly Report", lang: "en-us" },
        { config: CONFIG },
      ),
    ).toEqual({
      lang: "ja",
      altLang: "en-US",
      template: "research",
      theme: "technical",
    });
  });

  it("lets CLI override the shared template & theme", () => {
    const resolution = validateBilingualPair(
      { title: "报告", lang: "zh" },
      { title: "Report", lang: "en" },
      { cli: { template: "brief", theme: "editorial" }, config: CONFIG },
    );
    expect(resolution.template).toBe("brief");
    expect(resolution.theme).toBe("editorial");
  });

  it("falls back to config.defaults.lang on both sides and conflicts when identical", () => {
    expectLionError(
      () => validateBilingualPair({ title: "一" }, { title: "one" }, { config: CONFIG }),
      "bilingual-lang-conflict",
      1,
    );
  });

  it("rejects canonically identical BCP-47 tags (zh-cn vs zh-CN) and invalid BCP-47 tags", () => {
    expectLionError(
      () =>
        validateBilingualPair(
          { title: "一", lang: "zh-cn" },
          { title: "二", lang: "zh-CN" },
          { config: CONFIG },
        ),
      "bilingual-lang-conflict",
      1,
    );
    expectLionError(
      () =>
        validateBilingualPair(
          { title: "一", lang: "en_US" },
          { title: "one", lang: "zh" },
          { config: CONFIG },
        ),
      "lang-invalid",
      2,
    );
  });
});

describe("slugifyHeading", () => {
  const cases: readonly { readonly text: string; readonly expected: string }[] = [
    { text: "Getting Started!", expected: "getting-started" },
    { text: "安装指南", expected: "安装指南" },
    { text: "2. 性能对比", expected: "2-性能对比" },
    { text: "  Multi   Space  ", expected: "multi-space" },
    { text: "KPI & ROI 分析", expected: "kpi-roi-分析" },
  ];

  it.each(cases)("slugs $text -> $expected", ({ text, expected }) => {
    expect(slugifyHeading(text)).toBe(expected);
  });

  it("applies arbitrary BCP-47 language prefixes and dedupes with -1 suffixes", () => {
    expect(slugifyHeading("概览", { langPrefix: "zh-CN" })).toBe("zh-CN-概览");
    expect(slugifyHeading("Overview", { langPrefix: "en" })).toBe("en-overview");
    const seen = new Map<string, number>();
    expect(slugifyHeading("Same", { seen })).toBe("same");
    expect(slugifyHeading("Same", { seen })).toBe("same-1");
    expect(slugifyHeading("Same", { seen })).toBe("same-2");
  });
});

describe("extractTocEntries", () => {
  it("builds the h2/h3 tree with slugged ids", () => {
    const doc = [
      "## 安装指南",
      "intro",
      "### 环境要求",
      "### 快速开始",
      "## 性能对比",
      "### 基准数据",
    ].join("\n");
    const entries = extractTocEntries(parseMd(doc));
    expect(entries.map((e) => [e.id, e.text, e.depth])).toEqual([
      ["安装指南", "安装指南", 2],
      ["性能对比", "性能对比", 2],
    ]);
    expect(entries[0]?.children.map((c) => c.id)).toEqual(["环境要求", "快速开始"]);
    expect(entries[1]?.children.map((c) => c.id)).toEqual(["基准数据"]);
  });

  it("skips headings inside fenced code blocks", () => {
    const doc = [
      "## Real One",
      "",
      "```ts",
      "## Fake In Code",
      "### Also Fake",
      "```",
      "",
      "## Real Two",
    ].join("\n");
    const entries = extractTocEntries(parseMd(doc));
    expect(entries.map((e) => e.id)).toEqual(["real-one", "real-two"]);
  });

  it("strips closing hashes and supports language prefixes", () => {
    const entries = extractTocEntries(parseMd("## Closed Hash ##\n### 子标题"), {
      langPrefix: "ja",
    });
    expect(entries[0]?.id).toBe("ja-closed-hash");
    expect(entries[0]?.children[0]?.id).toBe("ja-子标题");
  });

  it("dedupes duplicate headings within one pane", () => {
    const entries = extractTocEntries(parseMd("## Same\n## Same\n### Same"));
    expect(entries.map((e) => e.id)).toEqual(["same", "same-1"]);
    expect(entries[1]?.children[0]?.id).toBe("same-2");
  });

  it("returns no entries for prose, h1 lines, and hash-less runs", () => {
    expect(extractTocEntries(parseMd("Just prose.\n\n- a list\n# h1 ignored\n##NoSpace"))).toEqual(
      [],
    );
  });

  it("strips inline code, emphasis, and links so TOC slugs match rendered heading ids", () => {
    const entries = extractTocEntries(
      parseMd("## `buildReport()` & **Core** [Spec](https://example.com)\n### `step_1`"),
    );
    expect(entries[0]?.text).toBe("buildReport() & Core Spec");
    expect(entries[0]?.id).toBe("buildreport-core-spec");
    expect(entries[0]?.children[0]?.text).toBe("step_1");
    expect(entries[0]?.children[0]?.id).toBe("step1");
  });
});
