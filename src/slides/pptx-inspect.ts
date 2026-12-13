import { readFile, writeFile } from "node:fs/promises";
import { posix } from "node:path";
import { XMLParser } from "fast-xml-parser";
import JSZip from "jszip";
import { PNG } from "pngjs";
import { readJpegDimensions } from "./figure.ts";
import { collectTruthNumbers, parseSlideSpec } from "./spec.ts";
import type { JsonValue } from "./spec.ts";

const EMU_PER_IN = 914400;

export interface ShapeBox {
  readonly name: string;
  readonly kind: string;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly isDecorative: boolean;
  readonly isChrome: boolean;
  readonly hasPayload: boolean;
  readonly hasNormAutofit: boolean;
  readonly fontPts: readonly number[];
  readonly estTextHIn: number;
  readonly innerHIn: number;
  readonly text: string;
}

export interface ImageInfo {
  readonly name: string;
  readonly mediaPath: string;
  readonly wIn: number;
  readonly hIn: number;
  readonly pxW: number;
  readonly pxH: number;
  readonly arDistortionPct: number;
}

export interface SlideInspection {
  readonly number: number;
  readonly partName: string;
  readonly text: string;
  readonly noteText: string;
  readonly headlineY: number | undefined;
  readonly headlinePt: number | undefined;
  readonly shapes: readonly ShapeBox[];
  readonly tableRowCounts: readonly number[];
  readonly chartLegendOverlays: number;
  readonly images: readonly ImageInfo[];
}

export interface DeckInspection {
  readonly slideWIn: number;
  readonly slideHIn: number;
  readonly hasNotesMasterRel: boolean;
  readonly hasNotesMasterIdLst: boolean;
  readonly slides: readonly SlideInspection[];
}

export interface DeckDiagnostic {
  readonly code: string;
  readonly slide: string;
  readonly message: string;
  readonly fix: string;
}

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  removeNSPrefix: true,
  trimValues: false,
  isArray: (name) =>
    [
      "Relationship",
      "sldId",
      "sp",
      "pic",
      "graphicFrame",
      "grpSp",
      "p",
      "r",
      "tr",
      "tc",
      "legend",
    ].includes(name),
});

function asList(val: unknown): readonly Record<string, unknown>[] {
  if (val === undefined || val === null) return [];
  if (Array.isArray(val)) return val as readonly Record<string, unknown>[];
  return [val as Record<string, unknown>];
}

function asObj(val: unknown): Record<string, unknown> | undefined {
  if (val !== null && typeof val === "object" && !Array.isArray(val)) {
    return val as Record<string, unknown>;
  }
  return undefined;
}

function resolveRelTarget(basePart: string, target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  return posix.normalize(posix.join(posix.dirname(basePart), target));
}

async function loadRels(
  zip: JSZip,
  partName: string,
): Promise<Map<string, { readonly type: string; readonly target: string }>> {
  const relsPath = posix.join(posix.dirname(partName), "_rels", `${posix.basename(partName)}.rels`);
  const entry = zip.files[relsPath];
  if (!entry) return new Map();
  const doc = xmlParser.parse(await entry.async("string")) as Record<string, unknown>;
  const relsObj = asObj(doc["Relationships"]);
  const map = new Map<string, { readonly type: string; readonly target: string }>();
  for (const rel of asList(relsObj?.["Relationship"])) {
    const id = String(rel["@_Id"] ?? "");
    if (id.length > 0) {
      map.set(id, {
        type: String(rel["@_Type"] ?? ""),
        target: resolveRelTarget(partName, String(rel["@_Target"] ?? "")),
      });
    }
  }
  return map;
}

export async function injectNotesMasterIdLst(pptxPath: string): Promise<boolean> {
  const orig = await readFile(pptxPath);
  const zip = await JSZip.loadAsync(orig);
  const presEntry = zip.files["ppt/presentation.xml"];
  if (!presEntry) return false;
  const rawXml = await presEntry.async("string");
  const presDoc = xmlParser.parse(rawXml) as Record<string, unknown>;
  const presObj = asObj(presDoc["presentation"]);
  if (presObj?.["notesMasterIdLst"] !== undefined) return false;

  const rels = await loadRels(zip, "ppt/presentation.xml");
  let nmRid: string | undefined;
  for (const [rid, rel] of rels.entries()) {
    if (rel.type.endsWith("/notesMaster")) {
      nmRid = rid;
      break;
    }
  }
  if (nmRid === undefined) return false;

  const pMatch = /<([A-Za-z0-9_]+:)?presentation\b/.exec(rawXml);
  const pPfx = pMatch?.[1] ?? "";
  const rMatch =
    /xmlns:([A-Za-z0-9_]+)="http:\/\/schemas\.openxmlformats\.org\/officeDocument\/2006\/relationships"/.exec(
      rawXml,
    );
  const rPfx = rMatch?.[1] !== undefined ? `${rMatch[1]}:` : "r:";
  const tag = `<${pPfx}notesMasterIdLst><${pPfx}notesMasterId ${rPfx}id="${nmRid}"/></${pPfx}notesMasterIdLst>`;

  const sldMasterClose = /<\/(?:[A-Za-z0-9_]+:)?sldMasterIdLst>/.exec(rawXml);
  let patchedXml: string;
  if (sldMasterClose) {
    const pos = sldMasterClose.index + sldMasterClose[0].length;
    patchedXml = rawXml.slice(0, pos) + tag + rawXml.slice(pos);
  } else {
    const sldIdStart = /<(?:[A-Za-z0-9_]+:)?sldIdLst\b/.exec(rawXml);
    if (!sldIdStart) return false;
    patchedXml = rawXml.slice(0, sldIdStart.index) + tag + rawXml.slice(sldIdStart.index);
  }

  zip.file("ppt/presentation.xml", patchedXml);
  const out = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  await writeFile(pptxPath, out);
  return true;
}

function collectTextRecursive(node: unknown, chunks: string[]): void {
  if (node === null || node === undefined) return;
  if (typeof node === "string" || typeof node === "number") return;
  if (Array.isArray(node)) {
    for (const item of node) collectTextRecursive(item, chunks);
    return;
  }
  const obj = node as Record<string, unknown>;
  if (obj["t"] !== undefined) {
    const tVal = obj["t"];
    if (typeof tVal === "string" || typeof tVal === "number") {
      chunks.push(String(tVal));
    } else if (asObj(tVal)?.["#text"] !== undefined) {
      chunks.push(String(asObj(tVal)?.["#text"]));
    }
  }
  for (const [k, v] of Object.entries(obj)) {
    if (k !== "t" && !k.startsWith("@_")) collectTextRecursive(v, chunks);
  }
}

function extractTxBodyMetrics(
  txBody: Record<string, unknown> | undefined,
  boxWIn: number,
  boxHIn: number,
): {
  hasAutofit: boolean;
  fontPts: readonly number[];
  estHIn: number;
  innerHIn: number;
  text: string;
} {
  if (!txBody) {
    return { hasAutofit: false, fontPts: [], estHIn: 0, innerHIn: boxHIn, text: "" };
  }
  const bodyPr = asObj(txBody["bodyPr"]);
  const hasAutofit = bodyPr?.["normAutofit"] !== undefined;
  const lIns = Number(bodyPr?.["@_lIns"] ?? 91440) / EMU_PER_IN;
  const rIns = Number(bodyPr?.["@_rIns"] ?? 91440) / EMU_PER_IN;
  const tIns = Number(bodyPr?.["@_tIns"] ?? 45720) / EMU_PER_IN;
  const bIns = Number(bodyPr?.["@_bIns"] ?? 45720) / EMU_PER_IN;
  const innerW = Math.max(0.25, boxWIn - lIns - rIns);
  const innerH = Math.max(0.1, boxHIn - tIns - bIns);

  const fontPts: number[] = [];
  const paras: string[] = [];
  let estH = 0;

  for (const p of asList(txBody["p"])) {
    const pPr = asObj(p["pPr"]);
    const defRPr = asObj(pPr?.["defRPr"]);
    const defSz = defRPr?.["@_sz"] !== undefined ? Number(defRPr["@_sz"]) / 100 : undefined;
    const pPts: number[] = [];
    const runs: string[] = [];
    for (const r of asList(p["r"])) {
      const rPr = asObj(r["rPr"]);
      const sz = rPr?.["@_sz"] !== undefined ? Number(rPr["@_sz"]) / 100 : defSz;
      const chunks: string[] = [];
      collectTextRecursive(r, chunks);
      const txt = chunks.join("");
      if (txt.length === 0) continue;
      runs.push(txt);
      if (sz !== undefined && !Number.isNaN(sz)) {
        fontPts.push(sz);
        pPts.push(sz);
      }
    }
    if (runs.length === 0 && p["fld"] !== undefined) {
      const fChunks: string[] = [];
      collectTextRecursive(p["fld"], fChunks);
      const fldTxt = fChunks.join("");
      if (fldTxt.length > 0) runs.push(fldTxt);
    }
    const joined = runs.join("").trim();
    if (joined.length === 0) continue;
    paras.push(joined);
    const maxPt = pPts.length > 0 ? Math.max(...pPts) : 16;
    const avgCharW = Math.max(0.05, (maxPt * 0.56) / 72);
    const charsPerLine = Math.max(8, Math.floor(innerW / avgCharW));
    let linesCount = 0;
    for (const seg of joined.split("\n")) {
      linesCount += Math.max(1, Math.ceil(seg.length / charsPerLine));
    }
    estH += (linesCount * maxPt * 1.2) / 72 + 0.04;
  }

  return {
    hasAutofit,
    fontPts,
    estHIn: estH,
    innerHIn: innerH,
    text: paras.join("\n"),
  };
}

function readTransformIn(spPr: Record<string, unknown> | undefined): {
  x0: number;
  y0: number;
  w: number;
  h: number;
} {
  const xfrm = asObj(spPr?.["xfrm"]);
  const off = asObj(xfrm?.["off"]);
  const ext = asObj(xfrm?.["ext"]);
  return {
    x0: Number(off?.["@_x"] ?? 0) / EMU_PER_IN,
    y0: Number(off?.["@_y"] ?? 0) / EMU_PER_IN,
    w: Number(ext?.["@_cx"] ?? 0) / EMU_PER_IN,
    h: Number(ext?.["@_cy"] ?? 0) / EMU_PER_IN,
  };
}

function readImagePixels(buf: Buffer): readonly [number, number] | undefined {
  if (
    buf.length >= 24 &&
    buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  ) {
    const png = PNG.sync.read(buf);
    return [png.width, png.height];
  }
  return readJpegDimensions(buf);
}

export async function inspectPptx(pptxPath: string): Promise<DeckInspection> {
  const zip = await JSZip.loadAsync(await readFile(pptxPath));
  const presEntry = zip.files["ppt/presentation.xml"];
  if (!presEntry) throw new Error(`Missing ppt/presentation.xml in ${pptxPath}`);
  const presDoc = xmlParser.parse(await presEntry.async("string")) as Record<string, unknown>;
  const pres = asObj(presDoc["presentation"]);
  const sldSz = asObj(pres?.["sldSz"]);
  const slideWIn = Number(sldSz?.["@_cx"] ?? 12192000) / EMU_PER_IN;
  const slideHIn = Number(sldSz?.["@_cy"] ?? 6858000) / EMU_PER_IN;

  const presRels = await loadRels(zip, "ppt/presentation.xml");
  let hasNotesMasterRel = false;
  for (const rel of presRels.values()) {
    if (rel.type.endsWith("/notesMaster")) {
      hasNotesMasterRel = true;
      break;
    }
  }
  const hasNotesMasterIdLst = pres?.["notesMasterIdLst"] !== undefined;

  const sldIdLst = asObj(pres?.["sldIdLst"]);
  const slideParts: string[] = [];
  for (const sid of asList(sldIdLst?.["sldId"])) {
    const rid = String(sid["@_id"] ?? "");
    const rel = presRels.get(rid);
    if (rel) slideParts.push(rel.target);
  }
  if (slideParts.length === 0) {
    for (const name of Object.keys(zip.files).sort()) {
      if (/^ppt\/slides\/slide\d+\.xml$/.test(name)) slideParts.push(name);
    }
  }

  const slides: SlideInspection[] = [];
  for (let idx = 0; idx < slideParts.length; idx++) {
    const partName = slideParts[idx] ?? "";
    const sEntry = zip.files[partName];
    if (!sEntry) continue;
    const sDoc = xmlParser.parse(await sEntry.async("string")) as Record<string, unknown>;
    const sld = asObj(sDoc["sld"]);
    const spTree = asObj(asObj(sld?.["cSld"])?.["spTree"]);
    const sRels = await loadRels(zip, partName);

    let noteText = "";
    for (const rel of sRels.values()) {
      if (rel.type.endsWith("/notesSlide")) {
        const nEntry = zip.files[rel.target];
        if (nEntry) {
          const nDoc = xmlParser.parse(await nEntry.async("string")) as Record<string, unknown>;
          const chunks: string[] = [];
          collectTextRecursive(nDoc, chunks);
          noteText = chunks.join(" ").replace(/\s+/g, " ").trim();
        }
        break;
      }
    }

    const shapes: ShapeBox[] = [];
    const slideTextParts: string[] = [];
    const tableRowCounts: number[] = [];
    let chartLegendOverlays = 0;
    const images: ImageInfo[] = [];

    for (const sp of asList(spTree?.["sp"])) {
      const nvPr = asObj(sp["nvSpPr"]);
      const cNvPr = asObj(nvPr?.["cNvPr"]);
      const name = String(cNvPr?.["@_name"] ?? "Shape");
      const ph = asObj(asObj(nvPr?.["nvPr"])?.["ph"]);
      const phType = String(ph?.["@_type"] ?? "");
      const { x0, y0, w, h } = readTransformIn(asObj(sp["spPr"]));
      const tx = extractTxBodyMetrics(asObj(sp["txBody"]), w, h);
      if (tx.text.length > 0) slideTextParts.push(tx.text);
      const isDeco = (w <= 0.04 || h <= 0.04) && tx.text.length === 0;
      const isChrome =
        ["sldNum", "ftr", "dt", "hdr"].includes(phType) ||
        y0 >= slideHIn - 0.55 ||
        (y0 <= 0.52 && tx.fontPts.every((p) => p <= 12.5) && tx.fontPts.length > 0);
      shapes.push({
        name,
        kind: "sp",
        x0,
        y0,
        x1: x0 + w,
        y1: y0 + h,
        isDecorative: isDeco,
        isChrome,
        hasPayload: tx.text.length > 0,
        hasNormAutofit: tx.hasAutofit,
        fontPts: tx.fontPts,
        estTextHIn: tx.estHIn,
        innerHIn: tx.innerHIn,
        text: tx.text,
      });
    }

    for (const pic of asList(spTree?.["pic"])) {
      const cNvPr = asObj(asObj(pic["nvPicPr"])?.["cNvPr"]);
      const name = String(cNvPr?.["@_name"] ?? "Picture");
      const { x0, y0, w, h } = readTransformIn(asObj(pic["spPr"]));
      const blip = asObj(asObj(pic["blipFill"])?.["blip"]);
      const embed = String(blip?.["@_embed"] ?? "");
      const rel = sRels.get(embed);
      if (rel) {
        const mEntry = zip.files[rel.target];
        if (mEntry && w > 0 && h > 0) {
          const px = readImagePixels(await mEntry.async("nodebuffer"));
          if (px && px[0] > 0 && px[1] > 0) {
            const boxAr = w / h;
            const imgAr = px[0] / px[1];
            const distPct = (Math.abs(boxAr - imgAr) / imgAr) * 100;
            images.push({
              name,
              mediaPath: rel.target,
              wIn: w,
              hIn: h,
              pxW: px[0],
              pxH: px[1],
              arDistortionPct: distPct,
            });
          }
        }
      }
      shapes.push({
        name,
        kind: "pic",
        x0,
        y0,
        x1: x0 + w,
        y1: y0 + h,
        isDecorative: false,
        isChrome: false,
        hasPayload: true,
        hasNormAutofit: false,
        fontPts: [],
        estTextHIn: 0,
        innerHIn: h,
        text: "",
      });
    }

    for (const gf of asList(spTree?.["graphicFrame"])) {
      const cNvPr = asObj(asObj(gf["nvGraphicFramePr"])?.["cNvPr"]);
      const name = String(cNvPr?.["@_name"] ?? "Graphic");
      const xfrm = asObj(gf["xfrm"]);
      const off = asObj(xfrm?.["off"]);
      const ext = asObj(xfrm?.["ext"]);
      const x0 = Number(off?.["@_x"] ?? 0) / EMU_PER_IN;
      const y0 = Number(off?.["@_y"] ?? 0) / EMU_PER_IN;
      const w = Number(ext?.["@_cx"] ?? 0) / EMU_PER_IN;
      const h = Number(ext?.["@_cy"] ?? 0) / EMU_PER_IN;
      const graphicData = asObj(asObj(gf["graphic"])?.["graphicData"]);
      const tbl = asObj(graphicData?.["tbl"]);
      const pts: number[] = [];
      if (tbl) {
        const rows = asList(tbl["tr"]);
        tableRowCounts.push(rows.length);
        for (const tr of rows) {
          for (const tc of asList(tr["tc"])) {
            const tx = extractTxBodyMetrics(asObj(tc["txBody"]), 2, 0.4);
            pts.push(...tx.fontPts);
            if (tx.text.length > 0) slideTextParts.push(tx.text);
          }
        }
      }
      const chartRef = asObj(graphicData?.["chart"]);
      if (chartRef) {
        const rid = String(chartRef["@_id"] ?? "");
        const rel = sRels.get(rid);
        const cEntry = rel ? zip.files[rel.target] : undefined;
        if (cEntry) {
          const cDoc = xmlParser.parse(await cEntry.async("string")) as Record<string, unknown>;
          const chart = asObj(asObj(cDoc["chartSpace"])?.["chart"]);
          for (const leg of asList(chart?.["legend"])) {
            const ov = asObj(leg["overlay"]);
            const val = ov?.["@_val"] !== undefined ? String(ov["@_val"]) : "1";
            if (val === "1" || val.toLowerCase() === "true") chartLegendOverlays += 1;
          }
        }
      }
      shapes.push({
        name,
        kind: "graphicFrame",
        x0,
        y0,
        x1: x0 + w,
        y1: y0 + h,
        isDecorative: false,
        isChrome: false,
        hasPayload: true,
        hasNormAutofit: false,
        fontPts: pts,
        estTextHIn: 0,
        innerHIn: h,
        text: "",
      });
    }

    const candidates = shapes
      .filter((s) => s.kind === "sp" && s.text.length > 0 && !s.isChrome && s.y0 < 1.25)
      .sort((a, b) => a.y0 - b.y0);
    const first = candidates[0];
    const headlineY = first?.y0;
    const headlinePt = first && first.fontPts.length > 0 ? Math.max(...first.fontPts) : undefined;

    slides.push({
      number: idx + 1,
      partName,
      text: slideTextParts.join("\n"),
      noteText,
      headlineY,
      headlinePt,
      shapes,
      tableRowCounts,
      chartLegendOverlays,
      images,
    });
  }

  return { slideWIn, slideHIn, hasNotesMasterRel, hasNotesMasterIdLst, slides };
}

function encloses(outer: ShapeBox, inner: ShapeBox, tol = 0.04): boolean {
  return (
    outer.x0 <= inner.x0 + tol &&
    outer.y0 <= inner.y0 + tol &&
    outer.x1 >= inner.x1 - tol &&
    outer.y1 >= inner.y1 - tol
  );
}

function shapesCollide(a: ShapeBox, b: ShapeBox): boolean {
  if (a.isDecorative || b.isDecorative || (!a.hasPayload && !b.hasPayload)) return false;
  if (a.kind === "sp" && a.text.length === 0 && encloses(a, b)) return false;
  if (b.kind === "sp" && b.text.length === 0 && encloses(b, a)) return false;
  const ix = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const iy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return ix > 0.06 && iy > 0.06 && ix * iy > 0.025;
}

export interface AuditDeckOptions {
  readonly minBodyPt?: number | undefined;
  readonly minCaptionPt?: number | undefined;
  readonly allowedPts?: readonly number[] | undefined;
  readonly maxTableRows?: number | undefined;
  readonly maxArPct?: number | undefined;
  readonly skipSlides?: readonly number[] | undefined;
  readonly specPath?: string | undefined;
  readonly truthPaths?: readonly string[] | undefined;
  readonly allowNumbers?: readonly string[] | undefined;
  readonly forbidPatterns?: readonly string[] | undefined;
}

export async function auditDeck(
  deck: DeckInspection,
  options: AuditDeckOptions = {},
): Promise<readonly DeckDiagnostic[]> {
  const minBodyPt = options.minBodyPt ?? 15;
  const minCaptionPt = options.minCaptionPt ?? 10;
  const allowedPts = options.allowedPts ?? [];
  const maxTableRows = options.maxTableRows ?? 8;
  const maxArPct = options.maxArPct ?? 0.5;
  const skipSet = new Set(options.skipSlides ?? []);
  const truthPaths = options.truthPaths ?? [];
  const allowNumbers = options.allowNumbers ?? [];
  const forbidPatterns = options.forbidPatterns ?? [];

  const diags: DeckDiagnostic[] = [];
  if (deck.hasNotesMasterRel && !deck.hasNotesMasterIdLst) {
    diags.push({
      code: "missing-notes-master",
      slide: "Package",
      message:
        "ppt/presentation.xml lacks <p:notesMasterIdLst>; Apple Keynote may refuse to open (-1728)",
      fix: "Run audit-pptx with --fix-keynote",
    });
  }

  const known = new Set<string>(["0.0000", ...allowNumbers]);
  for (const tp of truthPaths) {
    const payload = JSON.parse(await readFile(tp, "utf8")) as JsonValue;
    collectTruthNumbers(payload, known);
  }

  const headlineYs: number[] = [];
  const headlinePts: number[] = [];

  for (const s of deck.slides) {
    const sid = `Slide ${s.number}`;
    const skipped = skipSet.has(s.number);
    for (const shp of s.shapes) {
      if (
        shp.x0 < -0.06 ||
        shp.y0 < -0.06 ||
        shp.x1 > deck.slideWIn + 0.06 ||
        shp.y1 > deck.slideHIn + 0.06
      ) {
        diags.push({
          code: "out-of-bounds",
          slide: sid,
          message: `Shape '${shp.name}' (${shp.x0.toFixed(2)},${shp.y0.toFixed(2)})..(${shp.x1.toFixed(2)},${shp.y1.toFixed(2)}) exceeds ${deck.slideWIn.toFixed(2)}x${deck.slideHIn.toFixed(2)}in`,
          fix: "Clamp coordinates inside 0.5in safe margins",
        });
      }
      if (skipped || shp.isDecorative) continue;
      if (shp.hasNormAutofit) {
        diags.push({
          code: "autofit-shrink-enabled",
          slide: sid,
          message: `Shape '${shp.name}' enables a:normAutofit (TEXT_TO_FIT_SHAPE), silently shrinking font size`,
          fix: "Disable autofit and cut words to fit fixed slot",
        });
      }
      if (
        shp.kind === "sp" &&
        shp.text.length > 0 &&
        shp.innerHIn > 0.15 &&
        shp.estTextHIn > shp.innerHIn * 1.25 + 0.08
      ) {
        diags.push({
          code: "text-box-overflow",
          slide: sid,
          message: `Textbox '${shp.name}' wrapped height ~${shp.estTextHIn.toFixed(2)}in exceeds slot height ${shp.innerHIn.toFixed(2)}in`,
          fix: "Cut words or move explanation to Speaker Script instead of overflowing/shrinking",
        });
      }
      const floor = shp.isChrome ? minCaptionPt : minBodyPt;
      const code = shp.isChrome ? "caption-below-floor" : "font-below-floor";
      for (const pt of shp.fontPts) {
        if (pt < floor - 0.05) {
          diags.push({
            code,
            slide: sid,
            message: `Shape '${shp.name}' uses ${pt.toFixed(1)}pt < ${floor.toFixed(1)}pt floor`,
            fix: `Raise typography to >= ${floor.toFixed(1)}pt and cut excess words`,
          });
          break;
        }
      }
      if (allowedPts.length > 0 && !shp.isChrome) {
        for (const pt of shp.fontPts) {
          if (allowedPts.every((target) => Math.abs(pt - target) > 0.6)) {
            diags.push({
              code: "off-scale-font",
              slide: sid,
              message: `Shape '${shp.name}' uses rogue size ${pt.toFixed(1)}pt outside locked scale [${allowedPts.join(",")}]`,
              fix: "Use only locked TypographyScale token sizes",
            });
            break;
          }
        }
      }
    }

    if (!skipped) {
      for (let i = 0; i < s.shapes.length; i++) {
        const sa = s.shapes[i];
        if (!sa) continue;
        for (let j = i + 1; j < s.shapes.length; j++) {
          const sb = s.shapes[j];
          if (sb && shapesCollide(sa, sb)) {
            diags.push({
              code: "shape-overlap",
              slide: sid,
              message: `Shapes '${sa.name}' and '${sb.name}' bounding boxes intersect`,
              fix: "Assign disjoint fixed-region slot coordinates",
            });
          }
        }
      }
      for (const rc of s.tableRowCounts) {
        if (rc > maxTableRows) {
          diags.push({
            code: "table-row-overflow",
            slide: sid,
            message: `Table has ${rc} rows > ${maxTableRows} (Keynote inflates rows to ~0.40in and overflows)`,
            fix: `Split into side-by-side tables of <= ${maxTableRows} rows`,
          });
        }
      }
      if (s.chartLegendOverlays > 0) {
        diags.push({
          code: "chart-legend-overlay",
          slide: sid,
          message:
            "Native chart legend lacks <c:overlay val='0'/> and risks colliding with plot/title",
          fix: "Position legend at bottom with overlay=0",
        });
      }
      if (s.headlineY !== undefined && s.headlinePt !== undefined) {
        headlineYs.push(s.headlineY);
        headlinePts.push(s.headlinePt);
      }
    }

    for (const img of s.images) {
      if (img.arDistortionPct > maxArPct) {
        diags.push({
          code: "image-ar-distortion",
          slide: sid,
          message: `Image '${img.name}' (${img.mediaPath}) stretched by ${img.arDistortionPct.toFixed(2)}% > ${maxArPct.toFixed(2)}%`,
          fix: "Lock width or height from native pixel aspect ratio",
        });
      }
    }

    const combined = `${s.text}\n${s.noteText}`;
    if (truthPaths.length > 0) {
      const badNums = new Set<string>();
      for (const m of combined.matchAll(/(?<![\d.])\d\.\d{3,4}(?![\d])/g)) {
        if (!known.has(m[0])) badNums.add(m[0]);
      }
      if (badNums.size > 0) {
        diags.push({
          code: "unknown-decimal",
          slide: sid,
          message: `Unverified decimal(s): ${[...badNums].sort().slice(0, 6).join(", ")}`,
          fix: "Read numbers directly from frozen truth JSON",
        });
      }
    }
    for (const pat of forbidPatterns) {
      if (new RegExp(pat, "i").test(combined)) {
        diags.push({
          code: "forbidden-token",
          slide: sid,
          message: `Matched forbidden pattern '${pat}'`,
          fix: `Remove '${pat}' from slide and speaker notes`,
        });
      }
    }
  }

  if (headlineYs.length >= 2) {
    const minY = Math.min(...headlineYs);
    const maxY = Math.max(...headlineYs);
    if (maxY - minY > 0.16) {
      diags.push({
        code: "headline-drift",
        slide: "Global",
        message: `Headline Y-position drifts across content slides (${minY.toFixed(2)}in..${maxY.toFixed(2)}in)`,
        fix: "Lock headline Y to one master/slot coordinate across all content slides",
      });
    }
  }
  if (headlinePts.length >= 2) {
    const minP = Math.min(...headlinePts);
    const maxP = Math.max(...headlinePts);
    if (maxP - minP > 2.0) {
      diags.push({
        code: "headline-size-drift",
        slide: "Global",
        message: `Headline font size drifts (${minP.toFixed(1)}pt..${maxP.toFixed(1)}pt)`,
        fix: "Lock T2 Slide Headline to a single pt size across the deck",
      });
    }
  }

  if (options.specPath !== undefined) {
    const spec = parseSlideSpec(await readFile(options.specPath, "utf8"));
    const expectedTotal = spec.pages.length + spec.backups.length;
    if (deck.slides.length !== expectedTotal) {
      diags.push({
        code: "spec-slide-count-mismatch",
        slide: "Global",
        message: `PPTX has ${deck.slides.length} slides vs spec ${expectedTotal} (${spec.pages.length} main + ${spec.backups.length} backup)`,
        fix: "Rebuild PPTX directly from SLIDES_TEXT.md parser",
      });
    }
    const missingNotes = deck.slides.filter((s) => s.noteText.length === 0).map((s) => s.number);
    if (missingNotes.length > 0) {
      diags.push({
        code: "empty-speaker-notes",
        slide: "Global",
        message: `Slides [${missingNotes.join(", ")}] have empty speaker notes`,
        fix: "Populate notesSlide verbatim from SLIDES_TEXT.md",
      });
    }
  }

  return diags;
}

export async function dumpSlideText(pptxPath: string): Promise<string> {
  const deck = await inspectPptx(pptxPath);
  if (deck.slides.length === 0) return "[no slides; layouts and masters are not printed]";
  return deck.slides
    .map((s) => {
      const parts = [`<!-- Slide number: ${s.number} -->`];
      if (s.text.length > 0) parts.push(s.text);
      for (const img of s.images) parts.push(`![image](${img.name})`);
      if (s.noteText.length > 0) parts.push("", "### Notes:", s.noteText);
      return parts.join("\n");
    })
    .join("\n\n");
}
