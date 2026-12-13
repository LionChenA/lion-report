import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import {
  addBlankSlide,
  addSlideImage,
  addSlideLine,
  addSlideTextBox,
  createPresentation,
  getSlides,
  inches,
  loadPresentation,
  pt,
  savePresentation,
  setShapeRunFormat,
  setShapeTextAutoFit,
  setSlideNotes,
} from "@office-kit/pptx";
import { PNG } from "pngjs";
import { readJpegDimensions } from "./figure.ts";
import { injectNotesMasterIdLst } from "./pptx-inspect.ts";
import { parseSlideSpec } from "./spec.ts";
import type { ParsedBackup, ParsedPage } from "./spec.ts";

export interface BuildSlideDeckOptions {
  readonly specPath: string;
  readonly outputPath: string;
  readonly coverTemplatePath?: string | undefined;
  readonly assetsDir?: string | undefined;
  readonly fixKeynote?: boolean | undefined;
  readonly fontFamily?: string | undefined;
}

export interface BuildSlideDeckResult {
  readonly outputPath: string;
  readonly slides: number;
  readonly bytes: number;
  readonly keynotePatched: boolean;
}

function stripInlineMarkdown(text: string): string {
  return text
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .trim();
}

async function resolveVisualImage(
  visualText: string,
  pageNum: number,
  assetsDir: string,
): Promise<string | undefined> {
  const m = /([A-Za-z0-9_./-]+\.(?:png|jpg|jpeg))/i.exec(visualText);
  if (m?.[1]) {
    const candidate = resolve(assetsDir, m[1]);
    if (existsSync(candidate)) return candidate;
    const baseCandidate = resolve(assetsDir, m[1].split("/").pop() ?? m[1]);
    if (existsSync(baseCandidate)) return baseCandidate;
  }
  if (visualText.length > 0 && existsSync(assetsDir)) {
    const prefix = `fig_p${pageNum}_`;
    const files = (await readdir(assetsDir)).sort();
    const matched = files.find((f) => f.startsWith(prefix) && /\.(?:png|jpg|jpeg)$/i.test(f));
    if (matched) return resolve(assetsDir, matched);
  }
  return undefined;
}

function readImageAspect(buf: Buffer): number | undefined {
  if (
    buf.length >= 24 &&
    buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  ) {
    const png = PNG.sync.read(buf);
    return png.height > 0 ? png.width / png.height : undefined;
  }
  const j = readJpegDimensions(buf);
  return j && j[1] > 0 ? j[0] / j[1] : undefined;
}

function addHeadline(slide: ReturnType<typeof addBlankSlide>, text: string, font: string): void {
  const box = addSlideTextBox(slide, {
    x: inches(0.65),
    y: inches(0.45),
    w: inches(12.03),
    h: inches(0.78),
    text: stripInlineMarkdown(text),
    name: "Headline",
  });
  setShapeTextAutoFit(box, "none");
  setShapeRunFormat(box, 0, 0, { bold: true, size: 26, color: "#161B22", font });
}

function addBodyBullets(
  slide: ReturnType<typeof addBlankSlide>,
  lines: readonly string[],
  pos: { readonly x: number; readonly y: number; readonly w: number; readonly h: number },
  font: string,
  size = 16,
  name = "Anchors",
): void {
  if (lines.length === 0) return;
  const cleanLines = lines.map((ln) => `• ${stripInlineMarkdown(ln)}`);
  const box = addSlideTextBox(slide, {
    x: inches(pos.x),
    y: inches(pos.y),
    w: inches(pos.w),
    h: inches(pos.h),
    text: cleanLines.join("\n"),
    name,
  });
  setShapeTextAutoFit(box, "none");
  for (let i = 0; i < cleanLines.length; i++) {
    setShapeRunFormat(box, i, 0, { size, color: "#161B22", font });
  }
}

async function populateContentSlide(
  slide: ReturnType<typeof addBlankSlide>,
  page: ParsedPage,
  assetsDir: string,
  font: string,
): Promise<void> {
  const slot = page.slot ?? "visual-anchor";
  if (slot === "cover-minimal") {
    const titleBox = addSlideTextBox(slide, {
      x: inches(0.85),
      y: inches(2.15),
      w: inches(11.63),
      h: inches(1.5),
      text: stripInlineMarkdown(page.headline),
      name: "CoverTitle",
    });
    setShapeTextAutoFit(titleBox, "none");
    setShapeRunFormat(titleBox, 0, 0, { bold: true, size: 36, color: "#161B22", font });
    addBodyBullets(
      slide,
      page.anchors.slice(0, 3),
      { x: 0.85, y: 3.9, w: 11.63, h: 1.8 },
      font,
      18,
      "CoverSub",
    );
  } else {
    addHeadline(slide, page.headline, font);
    const imgPath = await resolveVisualImage(page.visual, page.number, assetsDir);
    if (slot === "two-col-synthesis") {
      addSlideLine(slide, {
        from: { x: inches(6.66), y: inches(1.38) },
        to: { x: inches(6.66), y: inches(5.9) },
        color: "#D0D7DE",
        widthEmu: pt(1),
      });
      const half = Math.ceil(page.anchors.length / 2);
      addBodyBullets(
        slide,
        page.anchors.slice(0, half),
        { x: 0.65, y: 1.38, w: 5.75, h: 4.55 },
        font,
        16,
        "LeftCol",
      );
      addBodyBullets(
        slide,
        page.anchors.slice(half),
        { x: 6.93, y: 1.38, w: 5.75, h: 4.55 },
        font,
        16,
        "RightCol",
      );
    } else if (slot === "statement-focus") {
      addBodyBullets(
        slide,
        page.anchors,
        { x: 0.65, y: 1.65, w: 12.03, h: 4.8 },
        font,
        18,
        "FocusBody",
      );
    } else if (imgPath !== undefined) {
      const imgBytes = await readFile(imgPath);
      const ar = readImageAspect(imgBytes) ?? 12.03 / 3.85;
      let w = 12.03;
      let h = w / ar;
      if (h > 3.85) {
        h = 3.85;
        w = h * ar;
      }
      const x = 0.65 + (12.03 - w) / 2;
      addSlideImage(slide, imgBytes, {
        x: inches(x),
        y: inches(1.28),
        w: inches(w),
        h: inches(h),
        format:
          imgPath.toLowerCase().endsWith(".jpg") || imgPath.toLowerCase().endsWith(".jpeg")
            ? "jpeg"
            : "png",
        name: "SlideVisual",
      });
      addBodyBullets(
        slide,
        page.anchors,
        { x: 0.65, y: 5.32, w: 12.03, h: 1.5 },
        font,
        16,
        "BottomAnchors",
      );
    } else {
      addBodyBullets(
        slide,
        page.anchors,
        { x: 0.65, y: 1.45, w: 12.03, h: 5.2 },
        font,
        16,
        "BodyAnchors",
      );
    }
  }

  const scriptText = page.scripts[0]?.text || page.goal || page.headline;
  setSlideNotes(slide, scriptText);
}

function populateBackupSlide(
  slide: ReturnType<typeof addBlankSlide>,
  backup: ParsedBackup,
  font: string,
): void {
  addHeadline(slide, `${backup.id} · ${backup.title.replace(/\*\([^)]*\)\*/g, "").trim()}`, font);
  const half = Math.ceil(backup.bodyLines.length / 2);
  addBodyBullets(
    slide,
    backup.bodyLines.slice(0, half),
    { x: 0.65, y: 1.35, w: 5.85, h: 5.0 },
    font,
    15,
    "BackupLeft",
  );
  addBodyBullets(
    slide,
    backup.bodyLines.slice(half),
    { x: 6.83, y: 1.35, w: 5.85, h: 5.0 },
    font,
    15,
    "BackupRight",
  );
  setSlideNotes(slide, backup.scriptText || backup.title);
}

export async function buildSlideDeck(
  options: BuildSlideDeckOptions,
): Promise<BuildSlideDeckResult> {
  const font = options.fontFamily ?? "Arial";
  const assetsDir = options.assetsDir ?? dirname(options.specPath);
  const spec = parseSlideSpec(await readFile(options.specPath, "utf8"));

  const hasCoverTemplate =
    options.coverTemplatePath !== undefined && existsSync(options.coverTemplatePath);
  const pres = hasCoverTemplate
    ? await loadPresentation(await readFile(options.coverTemplatePath))
    : createPresentation();

  let startIndex = 0;
  if (hasCoverTemplate && spec.pages.length > 0) {
    const existing = getSlides(pres);
    const coverSlide = existing[0];
    const p0 = spec.pages[0];
    if (coverSlide && p0) {
      const script0 = p0.scripts[0]?.text || p0.goal || p0.headline;
      setSlideNotes(coverSlide, script0);
      startIndex = 1;
    }
  }

  for (let i = startIndex; i < spec.pages.length; i++) {
    const page = spec.pages[i];
    if (!page) continue;
    const slide = addBlankSlide(pres);
    await populateContentSlide(slide, page, assetsDir, font);
  }

  for (const backup of spec.backups) {
    const slide = addBlankSlide(pres);
    populateBackupSlide(slide, backup, font);
  }

  const outBytes = await savePresentation(pres);
  await mkdir(dirname(options.outputPath), { recursive: true });
  await writeFile(options.outputPath, outBytes);

  const keynotePatched = options.fixKeynote
    ? await injectNotesMasterIdLst(options.outputPath)
    : false;
  return {
    outputPath: options.outputPath,
    slides: getSlides(pres).length,
    bytes: outBytes.byteLength,
    keynotePatched,
  };
}
