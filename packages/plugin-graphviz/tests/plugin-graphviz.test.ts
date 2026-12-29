import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildReport, checkReport } from "lion-report";
import { afterEach, describe, expect, it } from "vitest";
import { createGraphvizCodeBlockRenderer, GraphvizPluginConfigSchema } from "../src/index.ts";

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

const CJK_DOT_GRAPH = `digraph Pipeline {
  rankdir=LR;
  A [label="输入 Markdown / MDX"];
  B [label="安全门禁 (Safe Gate)"];
  C [label="单文件 HTML (CSP)"];
  A -> B -> C;
}`;

describe("@lion-report/plugin-graphviz", () => {
  it("validates config via Zod StandardSchemaV1 with R-02 CJK default margin", () => {
    const parsed = GraphvizPluginConfigSchema.parse({});
    expect(parsed.engine).toBe("dot");
    expect(parsed.nodeMargin).toBe("0.28,0.14");
    expect(() => GraphvizPluginConfigSchema.parse({ engine: "invalid" })).toThrow();
  });

  it("renders CJK + Latin DOT graphs deterministically with scoped SVG IDs across multiple charts", async () => {
    const dir = await makeTempDir("lr-dot-");
    const mdxPath = join(dir, "arch.mdx");
    await writeFile(
      mdxPath,
      `---\ntitle: 架构流转图\nlang: zh\n---\n\n\`\`\`dot\n${CJK_DOT_GRAPH}\n\`\`\`\n\n\`\`\`graphviz\n${CJK_DOT_GRAPH}\n\`\`\`\n`,
      "utf8",
    );

    const hooks = { codeBlockRenderers: [createGraphvizCodeBlockRenderer()] };
    const out1 = join(dir, "out1.html");
    const out2 = join(dir, "out2.html");

    await buildReport({ entryPath: mdxPath, outputPath: out1, projectRoot: dir, hooks });
    await buildReport({ entryPath: mdxPath, outputPath: out2, projectRoot: dir, hooks });

    const html1 = await readFile(out1, "utf8");
    const html2 = await readFile(out2, "utf8");

    expect(html1).toContain("lr-chart-graphviz");
    expect(html1).toContain("安全门禁 (Safe Gate)");
    expect(html1).toContain('id="lr-dot-zh-0-');
    expect(html1).toContain('id="lr-dot-zh-1-');
    expect(html1).not.toContain("<?xml");
    expect(html1).not.toContain("<!DOCTYPE svg");

    const sha1 = createHash("sha256").update(html1).digest("hex");
    const sha2 = createHash("sha256").update(html2).digest("hex");
    expect(sha1).toBe(sha2);
  });

  it("catches invalid DOT syntax during checkReport preflight (exitCode: 1)", async () => {
    const dir = await makeTempDir("lr-dot-err-");
    const mdxPath = join(dir, "bad-dot.mdx");
    await writeFile(
      mdxPath,
      `---\ntitle: Broken Graph\n---\n\n\`\`\`dot\ndigraph { A -> -> }\n\`\`\`\n`,
      "utf8",
    );

    await expect(
      checkReport({
        entryPath: mdxPath,
        projectRoot: dir,
        hooks: { codeBlockRenderers: [createGraphvizCodeBlockRenderer()] },
      }),
    ).rejects.toMatchObject({ code: "plugin-render-failed", exitCode: 1 });
  });
});
