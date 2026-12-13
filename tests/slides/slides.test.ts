import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runCli } from "../../src/bin/cli.ts";
import {
  auditDeck,
  auditRasterImage,
  buildSlideDeck,
  dumpSlideText,
  inspectPptx,
  parseSlideSpec,
  renderEchartsSvg,
  renderSvgToPng,
  validatePptxPackage,
  verifySpecFile,
} from "../../src/slides/index.ts";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "lion-report-slides-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

const SAMPLE_SPEC = `# Demo Deck

## Page 0 · Title Cover *(Alice · Short 0:05)*
- **Communication Goal:** Introduce topic cleanly.
- **Layout Slot:** \`cover-minimal\`
- **Restraint:** ZERO result numbers.
- **On-Slide:**
  - **Headline:** Graph Fusion Study
  - **Anchors:**
    - Team Overview

**Short Script (0:15 · 12 words):**
> Hello everyone, today we present our study on citation graph retrieval fusion.

## Page 1 · Main Result *(Bob · Short 0:25)*
- **Communication Goal:** Show primary gain on real metric.
- **Layout Slot:** \`visual-anchor\`
- **On-Slide:**
  - **Headline:** Late+Z Lifts nDCG@10 to 0.4633
  - **Visual:** \`fig_p1.png\`
  - **Anchors:**
    - Late+Z reaches 0.4633 vs Late 0.4433
    - Passes 300-DPI slot geometry gate

**Short Script (0:25 · 20 words):**
> Our fused ranker reaches 0.4633 nDCG at ten compared to 0.4433 for text alone across all seventy queries.

### Backup B1 · Extra Details
- Detail one: 0.4633 verified
- Detail two: clean layout

**Q&A Script (0:20 · 14 words):**
> Extra breakdown numbers sit in this backup slide with full truth verification enabled.
`;

describe("lion-report slides plugin", () => {
  it("parses and verifies spec with truth decimals", async () => {
    const dir = await makeTempDir();
    const specPath = join(dir, "SLIDES_TEXT.md");
    const truthPath = join(dir, "metrics.json");
    await writeFile(specPath, SAMPLE_SPEC, "utf8");
    await writeFile(truthPath, JSON.stringify({ late: 0.4433, fused: 0.4633 }), "utf8");

    const parsed = parseSlideSpec(SAMPLE_SPEC);
    expect(parsed.pages).toHaveLength(2);
    expect(parsed.backups).toHaveLength(1);

    const res = await verifySpecFile(specPath, {
      maxSlideWords: 55,
      maxWpm: 115,
      truthPaths: [truthPath],
    });
    expect(res.ok).toBe(true);
    expect(res.mainPages).toBe(2);
    expect(res.backupPages).toBe(1);
  });

  it("synthesizes ECharts SVG -> 300-DPI PNG and passes audit + PPTX build + validation", async () => {
    const dir = await makeTempDir();
    const specPath = join(dir, "SLIDES_TEXT.md");
    const truthPath = join(dir, "metrics.json");
    const figPath = join(dir, "fig_p1.png");
    const pptxPath = join(dir, "out.pptx");
    await writeFile(specPath, SAMPLE_SPEC, "utf8");
    await writeFile(truthPath, JSON.stringify({ late: 0.4433, fused: 0.4633 }), "utf8");

    const svg = renderEchartsSvg(
      {
        backgroundColor: "#FFFFFF",
        xAxis: { type: "category", data: ["Late", "Late+Z"] },
        yAxis: { type: "value" },
        series: [{ type: "bar", data: [0.4433, 0.4633] }],
      },
      1203,
      385,
    );
    const pngInfo = await renderSvgToPng(svg, figPath, {
      widthPx: 3609,
      font: { loadSystemFonts: false },
    });
    expect(pngInfo.width).toBe(3609);
    expect(pngInfo.height).toBe(1155);

    const figDiags = await auditRasterImage(figPath, { expectedPx: [3609, 1155] });
    expect(figDiags).toEqual([]);

    const coverCandidate = join(
      homedir(),
      "Downloads/isa407-lion-slides-gemini-bench/inputs/cover_template.pptx",
    );
    const built = await buildSlideDeck({
      specPath,
      outputPath: pptxPath,
      coverTemplatePath: existsSync(coverCandidate) ? coverCandidate : undefined,
      assetsDir: dir,
      fixKeynote: true,
    });
    expect(built.slides).toBe(3);

    const deck = await inspectPptx(pptxPath);
    const deckDiags = await auditDeck(deck, {
      minBodyPt: 15,
      minCaptionPt: 10,
      maxArPct: 0.5,
      skipSlides: [1],
      specPath,
      truthPaths: [truthPath],
    });
    expect(deckDiags).toEqual([]);

    const val = await validatePptxPackage(pptxPath);
    expect(val.ok).toBe(true);

    const dumped = await dumpSlideText(pptxPath);
    expect(dumped).toContain("0.4633");
    expect(dumped).toContain("### Notes:");
  }, 15_000);

  it("exposes slides subcommands through Cordis CLI with JSON envelope", async () => {
    const dir = await makeTempDir();
    const specPath = join(dir, "SLIDES_TEXT.md");
    const truthPath = join(dir, "metrics.json");
    const figPath = join(dir, "fig_p1.png");
    const pptxPath = join(dir, "cli.pptx");
    await writeFile(specPath, SAMPLE_SPEC, "utf8");
    await writeFile(truthPath, JSON.stringify({ late: 0.4433, fused: 0.4633 }), "utf8");
    const svg = renderEchartsSvg(
      {
        backgroundColor: "#FFFFFF",
        xAxis: { type: "category", data: ["A", "B"] },
        yAxis: { type: "value" },
        series: [{ type: "bar", data: [1, 2] }],
      },
      400,
      200,
    );
    await renderSvgToPng(svg, figPath, { widthPx: 1200, font: { loadSystemFonts: false } });

    const outChunks: string[] = [];
    const code1 = await runCli(["slides", "verify", specPath, "--truth", truthPath, "--json"], {
      cwd: dir,
      stdout: (c) => outChunks.push(c),
      stderr: () => undefined,
    });
    expect(code1).toBe(0);
    expect(JSON.parse(outChunks.join(""))).toMatchObject({ ok: true, command: "slides verify" });

    const code2 = await runCli(
      ["slides", "build", specPath, "-o", pptxPath, "--assets-dir", dir, "--fix-keynote", "--json"],
      { cwd: dir, stdout: () => undefined, stderr: () => undefined },
    );
    expect(code2).toBe(0);

    const outAudit: string[] = [];
    const code3 = await runCli(
      ["slides", "audit-pptx", pptxPath, "--spec", specPath, "--truth", truthPath, "--json"],
      { cwd: dir, stdout: (c) => outAudit.push(c), stderr: () => undefined },
    );
    expect(code3).toBe(0);
    expect(JSON.parse(outAudit.join(""))).toMatchObject({ ok: true, command: "slides audit-pptx" });

    const buf = await readFile(pptxPath);
    expect(buf.byteLength).toBeGreaterThan(1000);
  }, 15_000);
});
