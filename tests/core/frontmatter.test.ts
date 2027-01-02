import { describe, expect, it } from "vitest";
import { parseDocumentFrontmatter } from "../../src/core/config/frontmatter.ts";
import { resolveEffectiveBuildOptions } from "../../src/core/config/loader.ts";
import { DEFAULT_REPORT_CONFIG } from "../../src/core/config/schema.ts";
import { LionReportError } from "../../src/core/errors.ts";
import type { ExitCode } from "../../src/core/types.ts";

async function expectLionError(
  run: () => Promise<unknown> | unknown,
  code: string,
  exitCode: ExitCode,
): Promise<void> {
  try {
    await run();
  } catch (error) {
    if (!(error instanceof LionReportError)) throw error;
    expect(error.code).toBe(code);
    expect(error.exitCode).toBe(exitCode);
    return;
  }
  expect.fail(`expected LionReportError ${code}`);
}

const VALID_DOC = [
  "---",
  "title: 测试报告",
  "lang: zh-cn",
  "tags:",
  "  - core",
  "  - report",
  "---",
  "",
  "## Body text",
].join("\n");

describe("parseDocumentFrontmatter", () => {
  it("splits frontmatter, canonicalizes BCP-47 lang, and preserves the body line offset", () => {
    const parsed = parseDocumentFrontmatter(VALID_DOC, "report.md");
    expect(parsed.frontmatter.title).toBe("测试报告");
    expect(parsed.frontmatter.lang).toBe("zh-CN");
    expect(parsed.frontmatter.tags).toEqual(["core", "report"]);
    expect(parsed.body).toBe("\n## Body text");
    expect(parsed.bodyStartLine).toBe(8);
  });

  it("accepts arbitrary valid BCP-47 tags and @scope/name template & theme refs", () => {
    const parsed = parseDocumentFrontmatter(
      '---\ntitle: Quarterly Brief\nlang: ja\ntemplate: "@acme/exec-brief"\ntheme: "@acme/dark-paper"\n---\nBody\n',
    );
    expect(parsed.frontmatter.lang).toBe("ja");
    expect(parsed.frontmatter.template).toBe("@acme/exec-brief");
    expect(parsed.frontmatter.theme).toBe("@acme/dark-paper");
  });

  it("keeps a body with no leading blank line anchored at its line", () => {
    const parsed = parseDocumentFrontmatter("---\ntitle: A\n---\nBody line");
    expect(parsed.body).toBe("Body line");
    expect(parsed.bodyStartLine).toBe(4);
  });

  it("fails frontmatter-invalid (exit 1) on missing, unterminated, and malformed blocks", async () => {
    await expectLionError(() => parseDocumentFrontmatter("## No fence"), "frontmatter-invalid", 1);
    await expectLionError(
      () => parseDocumentFrontmatter("---\ntitle: A\n## never closed"),
      "frontmatter-invalid",
      1,
    );
    await expectLionError(
      () => parseDocumentFrontmatter("---\ntitle: [unclosed\n---\n"),
      "frontmatter-invalid",
      1,
    );
  });

  it("fails frontmatter-invalid on missing title, unknown keys, malformed date/tags, and invalid BCP-47 lang", async () => {
    await expectLionError(
      () => parseDocumentFrontmatter("---\nlang: zh\n---\n"),
      "frontmatter-invalid",
      1,
    );
    await expectLionError(
      () => parseDocumentFrontmatter("---\ntitle: A\nrogue: true\n---\n"),
      "frontmatter-invalid",
      1,
    );
    await expectLionError(
      () => parseDocumentFrontmatter("---\ntitle: A\ndate: Dec 2026\n---\n"),
      "frontmatter-invalid",
      1,
    );
    await expectLionError(
      () => parseDocumentFrontmatter("---\ntitle: A\ntags: []\n---\n"),
      "frontmatter-invalid",
      1,
    );
    await expectLionError(
      () => parseDocumentFrontmatter('---\ntitle: A\nlang: "en_US"\n---\n'),
      "frontmatter-invalid",
      1,
    );
  });

  it("accepts the full optional shape", () => {
    const doc =
      "---\ntitle: T\nsubtitle: S\ntheme: editorial\ndate: 2026-12-07\nauthor: Lion\ntoc: true\nsummary: 好\n---\n";
    const { frontmatter } = parseDocumentFrontmatter(doc);
    expect(frontmatter).toEqual({
      title: "T",
      subtitle: "S",
      theme: "editorial",
      date: "2026-12-07",
      author: "Lion",
      toc: true,
      summary: "好",
    });
  });
});

describe("resolveEffectiveBuildOptions", () => {
  const config = DEFAULT_REPORT_CONFIG;

  it("resolves toc as CLI > frontmatter > config > template default > false", () => {
    const cases = [
      {
        cli: { toc: false },
        frontmatterToc: true,
        configToc: undefined,
        templateDefault: true,
        expected: false,
      },
      {
        cli: undefined,
        frontmatterToc: true,
        configToc: false,
        templateDefault: true,
        expected: true,
      },
      {
        cli: undefined,
        frontmatterToc: undefined,
        configToc: undefined,
        templateDefault: true,
        expected: true,
      },
      {
        cli: undefined,
        frontmatterToc: undefined,
        configToc: undefined,
        templateDefault: undefined,
        expected: false,
      },
    ];
    for (const c of cases) {
      const options = resolveEffectiveBuildOptions({
        cli: c.cli,
        frontmatter:
          c.frontmatterToc === undefined ? undefined : { title: "T", toc: c.frontmatterToc },
        config:
          c.configToc === undefined
            ? config
            : { ...config, defaults: { ...config.defaults, toc: c.configToc } },
        templateDefaultToc: c.templateDefault,
      });
      expect(options.toc).toBe(c.expected);
    }
  });

  it("resolves theme as CLI > frontmatter > explicit project config > templateDefaultTheme > built-in editorial", () => {
    // Template defaultTheme beats implicit built-in editorial when project config did not set theme
    expect(
      resolveEffectiveBuildOptions({
        frontmatter: { title: "T" },
        config,
        templateDefaultTheme: "technical",
      }).theme,
    ).toBe("technical");

    // Explicit project config defaults.theme beats templateDefaultTheme
    expect(
      resolveEffectiveBuildOptions({
        frontmatter: { title: "T" },
        config: {
          ...config,
          defaults: { ...config.defaults, theme: "editorial" },
          explicitThemeConfigured: true,
        },
        templateDefaultTheme: "technical",
      }).theme,
    ).toBe("editorial");

    // Frontmatter & CLI beat explicit project config
    expect(
      resolveEffectiveBuildOptions({
        cli: { lang: "ja" },
        frontmatter: { title: "T", theme: "@acme/slate" },
        config: {
          ...config,
          defaults: { ...config.defaults, template: "research", theme: "editorial" },
          explicitThemeConfigured: true,
        },
        templateDefaultTheme: "technical",
      }),
    ).toEqual({
      lang: "ja",
      template: "research",
      theme: "@acme/slate",
      toc: false,
    });
  });
});
