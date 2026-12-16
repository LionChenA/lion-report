import { cp, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runCli } from "../../src/bin/cli.ts";
import { CordisPluginHost } from "../../src/cordis/index.ts";
import {
  LionReportError,
  ReportConfigSchema,
  buildReport,
  checkReport,
  inspectSingleFileHtml,
} from "../../src/core/index.ts";
import type { CliJsonEnvelope } from "../../src/core/index.ts";

const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const FIXTURES_DIR = join(REPO_ROOT, "fixtures");
const SEC_NEG_DIR = join(FIXTURES_DIR, "security-negative");
const TESTS_DIR = join(REPO_ROOT, "tests");
const THIS_TEST_FILE = fileURLToPath(import.meta.url);

let workspace: string;

async function collectTsFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectTsFiles(full)));
    } else if (entry.isFile() && entry.name.endsWith(".ts")) {
      files.push(full);
    }
  }
  return files;
}

beforeEach(async () => {
  workspace = await realpath(await mkdtemp(join(tmpdir(), "lr-fixtures-corpus-")));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

describe("Tracked fixtures/ corpus E2E & test-suite legacy hygiene", () => {
  it("compiles fixtures/prose-basic.md with 0 scripts (script-src 'none') when themeToggle=false", async () => {
    const entryPath = join(FIXTURES_DIR, "prose-basic.md");
    const outPath = join(workspace, "prose-basic.html");
    const configPath = join(workspace, "no-toggle.json");
    await writeFile(configPath, JSON.stringify({ themeToggle: false }), "utf8");

    const checked = await checkReport({
      entryPath,
      projectRoot: workspace,
      configPath,
    });
    expect(checked.lang).toBe("en");

    const built = await buildReport({
      entryPath,
      outputPath: outPath,
      projectRoot: workspace,
      configPath,
    });
    expect(built.guard.ok).toBe(true);

    const html = await readFile(outPath, "utf8");
    expect(inspectSingleFileHtml(html)).toEqual([]);
    expect(html).not.toContain("<script");
    expect(html).toContain("script-src 'none';");
    expect(html).toContain("connect-src 'none';");
  }, 60_000);

  it("compiles fixtures/display-shiki-katex.mdx across htmlAndMathml, mathml, and disabled modes with unlisted-language warning", async () => {
    const entryPath = join(FIXTURES_DIR, "display-shiki-katex.mdx");
    const host = new CordisPluginHost({ projectRoot: workspace });
    try {
      // 1. Default: shiki=true, katex="htmlAndMathml"
      await host.syncWithConfig(ReportConfigSchema.parse({}));
      const outFull = join(workspace, "display-full.html");
      const resFull = await buildReport({
        entryPath,
        outputPath: outFull,
        projectRoot: workspace,
        hooks: host.getHooks(),
      });
      expect(resFull.guard.ok).toBe(true);
      expect(resFull.diagnostics.some((w) => w.code === "shiki-lang-unlisted")).toBe(true);
      const htmlFull = await readFile(outFull, "utf8");
      expect(inspectSingleFileHtml(htmlFull)).toEqual([]);
      expect(htmlFull).toContain("shiki");
      expect(htmlFull).toContain("fallback plain pre/code");
      expect(htmlFull).toContain("katex");
      const woff2Count = [...htmlFull.matchAll(/data:font\/woff2;base64,/g)].length;
      expect(woff2Count).toBe(20);

      // 2. katex="mathml" -> MathML output with 0 embedded fonts
      await host.syncWithConfig(
        ReportConfigSchema.parse({ features: { shiki: true, katex: "mathml" } }),
      );
      const outMathml = join(workspace, "display-mathml.html");
      await buildReport({
        entryPath,
        outputPath: outMathml,
        projectRoot: workspace,
        hooks: host.getHooks(),
      });
      const htmlMathml = await readFile(outMathml, "utf8");
      expect(inspectSingleFileHtml(htmlMathml)).toEqual([]);
      expect(htmlMathml).toContain("<math");
      expect(htmlMathml).not.toContain("data:font/woff2;base64,");

      // 3. shiki=false, katex=false -> remark-math unmounts so LaTeX braces in .mdx are rejected by Safe MDX Gate,
      // while .md math/code compiles cleanly as plain text with 0 Shiki/KaTeX payloads
      await host.syncWithConfig(
        ReportConfigSchema.parse({ features: { shiki: false, katex: false } }),
      );
      await expect(
        buildReport({
          entryPath,
          outputPath: join(workspace, "display-mdx-no-math.html"),
          projectRoot: workspace,
          hooks: host.getHooks(),
        }),
      ).rejects.toMatchObject({ code: "mdx-syntax-error", exitCode: 1 });

      const mdMathEntry = join(workspace, "plain-math.md");
      await writeFile(
        mdMathEntry,
        [
          "---",
          'title: "Plain Markdown Disabled Features"',
          "lang: en",
          "---",
          "",
          "```typescript",
          "const answer = 42;",
          "```",
          "",
          "Inline $E = mc^2$ and $$\\frac{1}{\\sigma}$$ stay literal without KaTeX.",
          "",
        ].join("\n"),
        "utf8",
      );
      const outPlain = join(workspace, "display-plain.html");
      await buildReport({
        entryPath: mdMathEntry,
        outputPath: outPlain,
        projectRoot: workspace,
        hooks: host.getHooks(),
      });
      const htmlPlain = await readFile(outPlain, "utf8");
      expect(inspectSingleFileHtml(htmlPlain)).toEqual([]);
      expect(htmlPlain).not.toContain("data:font/woff2;base64,");
      expect(htmlPlain).not.toContain('class="katex"');
      expect(htmlPlain).not.toContain('class="shiki');
    } finally {
      await host.dispose();
    }
  }, 120_000);

  it("compiles fixtures/bilingual/report.{zh,en}.mdx via CLI with inlined SVG and dual language panes", async () => {
    const zhEntry = join(FIXTURES_DIR, "bilingual", "report.zh.mdx");
    const enEntry = join(FIXTURES_DIR, "bilingual", "report.en.mdx");
    const outPath = join(workspace, "bilingual-fixture.html");
    const stdout: string[] = [];
    const code = await runCli(["build", zhEntry, "--alt", enEntry, "-o", outPath, "--json"], {
      cwd: workspace,
      userConfigDir: join(workspace, "no-user"),
      stdout: (c) => stdout.push(c),
      stderr: () => undefined,
    });
    expect(code).toBe(0);
    const env = JSON.parse(stdout.join("")) as CliJsonEnvelope;
    expect(env.ok).toBe(true);
    const html = await readFile(outPath, "utf8");
    expect(inspectSingleFileHtml(html)).toEqual([]);
    expect(html).toContain('data-lang-pane="zh"');
    expect(html).toContain('data-lang-pane="en"');
    expect(html).toContain("data:image/svg+xml;base64,");
  }, 120_000);

  it("enforces all 7 security-negative fixtures with exitCode 1 and matching diagnostic codes", async () => {
    const proseEntry = join(FIXTURES_DIR, "prose-basic.md");

    // 1. mdx-expression.mdx
    await expect(
      checkReport({
        entryPath: join(SEC_NEG_DIR, "mdx-expression.mdx"),
        projectRoot: workspace,
      }),
    ).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof LionReportError &&
        err.exitCode === 1 &&
        err.diagnostics.some((d) => d.code === "mdx-expression-forbidden")
      );
    });

    // 2. mdx-import-export.mdx
    await expect(
      checkReport({
        entryPath: join(SEC_NEG_DIR, "mdx-import-export.mdx"),
        projectRoot: workspace,
      }),
    ).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof LionReportError &&
        err.exitCode === 1 &&
        err.diagnostics.some((d) => d.code === "mdx-esm-forbidden")
      );
    });

    // 3a. unsafe-links.md (full file fails preflight first on remote image)
    const unsafeLinksRaw = await readFile(join(SEC_NEG_DIR, "unsafe-links.md"), "utf8");
    await expect(
      checkReport({
        entryPath: join(SEC_NEG_DIR, "unsafe-links.md"),
        projectRoot: workspace,
      }),
    ).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof LionReportError &&
        err.exitCode === 1 &&
        err.diagnostics.some((d) => d.code === "remote-asset-forbidden")
      );
    });

    // 3b. unsafe-links.md (links-only section fails Single-File Guard on javascript: & data:text/html links)
    const linksOnlyPath = join(workspace, "unsafe-links-only.md");
    await writeFile(
      linksOnlyPath,
      unsafeLinksRaw.split("## Remote Media")[0] ?? unsafeLinksRaw,
      "utf8",
    );
    await expect(
      buildReport({
        entryPath: linksOnlyPath,
        outputPath: join(workspace, "should-not-write.html"),
        projectRoot: workspace,
      }),
    ).rejects.toMatchObject({
      code: "single-file-guard-failed",
      exitCode: 1,
    });

    // 4. css-unsafe-url/ theme directory
    await expect(
      checkReport({
        entryPath: proseEntry,
        projectRoot: workspace,
        theme: join(SEC_NEG_DIR, "css-unsafe-url"),
      }),
    ).rejects.toMatchObject({
      code: "unsafe-asset-css",
      exitCode: 1,
    });

    // 5. disallowed-js-asset/ component directory
    const wsDisallowed = join(workspace, "ws-disallowed");
    await cp(
      join(SEC_NEG_DIR, "disallowed-js-asset"),
      join(wsDisallowed, ".lion-report", "components", "DisallowedJs"),
      { recursive: true },
    );
    await expect(
      checkReport({
        entryPath: proseEntry,
        projectRoot: wsDisallowed,
      }),
    ).rejects.toMatchObject({
      code: "disallowed-asset-file",
      exitCode: 1,
    });

    // 6. liquid-forbidden-tags/ component directory
    const wsLiquid = join(workspace, "ws-liquid");
    await cp(
      join(SEC_NEG_DIR, "liquid-forbidden-tags"),
      join(wsLiquid, ".lion-report", "components", "ForbiddenLiquid"),
      { recursive: true },
    );
    const liquidDoc = join(wsLiquid, "doc.mdx");
    await writeFile(liquidDoc, "---\ntitle: Liquid Negative\n---\n\n<ForbiddenLiquid />\n", "utf8");
    await expect(
      buildReport({
        entryPath: liquidDoc,
        outputPath: join(wsLiquid, "out.html"),
        projectRoot: wsLiquid,
      }),
    ).rejects.toMatchObject({
      code: "unsafe-liquid-template",
      exitCode: 1,
    });

    // 7. undeclared-behavior/ component directory
    const wsBehavior = join(workspace, "ws-behavior");
    await cp(
      join(SEC_NEG_DIR, "undeclared-behavior"),
      join(wsBehavior, ".lion-report", "components", "UndeclaredBehavior"),
      { recursive: true },
    );
    const behaviorDoc = join(wsBehavior, "doc.mdx");
    await writeFile(
      behaviorDoc,
      "---\ntitle: Behavior Negative\n---\n\n<UndeclaredBehavior />\n",
      "utf8",
    );
    await expect(
      buildReport({
        entryPath: behaviorDoc,
        outputPath: join(wsBehavior, "out.html"),
        projectRoot: wsBehavior,
      }),
    ).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof LionReportError &&
        err.exitCode === 1 &&
        (err.code === "unknown-behavior" || err.code === "undeclared-behavior")
      );
    });
  }, 60_000);

  it("keeps tests/ completely free of legacy M1 Astro/primitive.json/registerPrimitive/devWorkbench test fixtures", async () => {
    const testFiles = (await collectTsFiles(TESTS_DIR)).filter((f) => f !== THIS_TEST_FILE);
    expect(testFiles.length).toBeGreaterThanOrEqual(19);
    const bannedPatterns: readonly RegExp[] = [
      /Template\.astro/,
      /primitive\.json/,
      /data-lr-script=/,
      /data-lr-action=/,
      /\bregister(?:Primitive|Theme|Asset)\s*\(/,
      /\bdevServerEnhancer\b/,
      /\bcreateDevWorkbenchEnhancer\b/,
    ];
    const legacySchemaV1Pattern = /["']?schemaVersion["']?\s*:\s*1\b/g;

    for (const file of testFiles) {
      const content = await readFile(file, "utf8");
      for (const pattern of bannedPatterns) {
        expect(content, `${file} still matches legacy pattern: ${String(pattern)}`).not.toMatch(
          pattern,
        );
      }
      const v1Matches = [...content.matchAll(legacySchemaV1Pattern)];
      // Only `assets.test.ts` contains a single negative schema-rejection assertion for `{ schemaVersion: 1 }`.
      const allowedCount = basename(file) === "assets.test.ts" ? 1 : 0;
      expect(
        v1Matches.length,
        `${file} has unexpected legacy schemaVersion: 1 count`,
      ).toBeLessThanOrEqual(allowedCount);
    }
  });
});
