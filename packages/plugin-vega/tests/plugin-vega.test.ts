import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildReport, checkReport } from "lion-report";
import { afterEach, describe, expect, it } from "vitest";
import { createVegaCodeBlockRenderer, VegaPluginConfigSchema } from "../src/index.ts";

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

const CJK_VEGA_LITE_SPEC = JSON.stringify({
  width: 360,
  height: 180,
  data: {
    values: [
      { quarter: "2026 Q1 华东", revenue: 120 },
      { quarter: "2026 Q2 华南", revenue: 185 },
      { quarter: "2026 Q3 华北", revenue: 162 },
    ],
  },
  mark: "bar",
  encoding: {
    x: { field: "quarter", type: "nominal", title: "季度区域 (Region)" },
    y: { field: "revenue", type: "quantitative", title: "营收 (百万元)" },
  },
});

describe("@lion-report/plugin-vega", () => {
  it("validates config via Zod StandardSchemaV1 and rejects unknown keys", () => {
    expect(VegaPluginConfigSchema.parse({}).padding).toBe(18);
    expect(() => VegaPluginConfigSchema.parse({ unknownFlag: true })).toThrow();
  });

  it("renders mixed CJK + Latin Vega-Lite SVG through buildReport + guardSingleFile deterministically", async () => {
    const dir = await makeTempDir("lr-vega-");
    const mdxPath = join(dir, "chart.mdx");
    await writeFile(
      mdxPath,
      `---\ntitle: 季度营收分析\nlang: zh\n---\n\n\`\`\`vega-lite\n${CJK_VEGA_LITE_SPEC}\n\`\`\`\n\n\`\`\`vega-lite\n${CJK_VEGA_LITE_SPEC}\n\`\`\`\n`,
      "utf8",
    );

    const hooks = { codeBlockRenderers: [createVegaCodeBlockRenderer()] };
    const out1 = join(dir, "out1.html");
    const out2 = join(dir, "out2.html");

    await buildReport({ entryPath: mdxPath, outputPath: out1, projectRoot: dir, hooks });
    await buildReport({ entryPath: mdxPath, outputPath: out2, projectRoot: dir, hooks });

    const html1 = await readFile(out1, "utf8");
    const html2 = await readFile(out2, "utf8");

    expect(html1).toContain("lr-chart-vega");
    expect(html1).toContain("2026 Q1 华东");
    expect(html1).toContain("季度区域 (Region)");
    expect(html1).not.toContain("<?xml");

    const sha1 = createHash("sha256").update(html1).digest("hex");
    const sha2 = createHash("sha256").update(html2).digest("hex");
    expect(sha1).toBe(sha2);
  });

  it("catches invalid Vega-Lite specs during checkReport preflight (exitCode: 1)", async () => {
    const dir = await makeTempDir("lr-vega-err-");
    const mdxPath = join(dir, "bad.mdx");
    await writeFile(
      mdxPath,
      `---\ntitle: Broken Chart\n---\n\n\`\`\`vega-lite\n{ invalid json\n\`\`\`\n`,
      "utf8",
    );

    await expect(
      checkReport({
        entryPath: mdxPath,
        projectRoot: dir,
        hooks: { codeBlockRenderers: [createVegaCodeBlockRenderer()] },
      }),
    ).rejects.toMatchObject({ code: "plugin-render-failed", exitCode: 1 });
  });
});
