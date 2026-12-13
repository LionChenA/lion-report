import { existsSync } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { basename, dirname } from "node:path";
import * as echarts from "echarts";
import type { EChartsOption } from "echarts";
import { Resvg } from "@resvg/resvg-js";
import type { ResvgRenderOptions } from "@resvg/resvg-js";
import { PNG } from "pngjs";
import satori from "satori";
import type { SatoriOptions } from "satori";

export interface FigureDiagnostic {
  readonly code: string;
  readonly target: string;
  readonly message: string;
  readonly fix: string;
}

export interface AuditFigureOptions {
  readonly expectedPx?: readonly [number, number] | undefined;
  readonly minWidthPx?: number | undefined;
}

export async function auditRasterImage(
  imgPath: string,
  options: AuditFigureOptions = {},
): Promise<readonly FigureDiagnostic[]> {
  const label = basename(imgPath);
  const minWidthPx = options.minWidthPx ?? 800;
  if (!existsSync(imgPath)) {
    return [
      {
        code: "figure-missing",
        target: label,
        message: `Missing image: ${imgPath}`,
        fix: "Generate the figure PNG before building the deck",
      },
    ];
  }
  const st = await stat(imgPath);
  if (!st.isFile() || st.size === 0) {
    return [
      {
        code: "figure-missing",
        target: label,
        message: `Empty or non-file image: ${imgPath}`,
        fix: "Generate the figure PNG before building the deck",
      },
    ];
  }

  const buf = await readFile(imgPath);
  const diags: FigureDiagnostic[] = [];
  let width = 0;
  let height = 0;

  if (
    buf.length >= 24 &&
    buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  ) {
    const png = PNG.sync.read(buf);
    width = png.width;
    height = png.height;
    let minLum = 255;
    let maxLum = 0;
    for (let i = 0; i < png.data.length; i += 4) {
      const r = png.data[i] ?? 0;
      const g = png.data[i + 1] ?? 0;
      const b = png.data[i + 2] ?? 0;
      const lum = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
      if (lum < minLum) minLum = lum;
      if (lum > maxLum) maxLum = lum;
    }
    if (maxLum - minLum < 5) {
      diags.push({
        code: "figure-blank",
        target: label,
        message: `Image ${width}x${height} has near-zero contrast (${minLum}..${maxLum})`,
        fix: "Verify plotting commands drew visible artists onto the canvas",
      });
    }
  } else {
    const jpegDims = readJpegDimensions(buf);
    if (jpegDims === undefined) {
      return [
        {
          code: "figure-invalid",
          target: label,
          message: `Unsupported or corrupt raster header: ${label}`,
          fix: "Export figures as valid PNG",
        },
      ];
    }
    [width, height] = jpegDims;
  }

  if (options.expectedPx !== undefined) {
    const [expW, expH] = options.expectedPx;
    if (width !== expW || height !== expH) {
      diags.push({
        code: "figure-pixel-mismatch",
        target: label,
        message: `Pixels ${width}x${height} != expected ${expW}x${expH} (causes AR distortion or font scaling)`,
        fix: `Render SVG at exact target width ${expW}px and matching aspect ratio`,
      });
    }
  } else if (width < minWidthPx) {
    diags.push({
      code: "figure-low-res",
      target: label,
      message: `Width ${width}px < ${minWidthPx}px minimum`,
      fix: "Render slide schematics at >= 300 DPI for crisp projection",
    });
  }

  return diags;
}

export function readJpegDimensions(buf: Buffer): readonly [number, number] | undefined {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return undefined;
  let offset = 2;
  while (offset + 9 < buf.length) {
    if (buf[offset] !== 0xff) break;
    const marker = buf[offset + 1] ?? 0;
    const len = buf.readUInt16BE(offset + 2);
    if (marker >= 0xc0 && marker <= 0xc3) {
      const h = buf.readUInt16BE(offset + 5);
      const w = buf.readUInt16BE(offset + 7);
      return [w, h];
    }
    if (len < 2) break;
    offset += 2 + len;
  }
  return undefined;
}

export function renderEchartsSvg(option: EChartsOption, width: number, height: number): string {
  const chart = echarts.init(null, null, { renderer: "svg", ssr: true, width, height });
  chart.setOption({ animation: false, ...option });
  const svg = chart.renderToSVGString({ useViewBox: true });
  chart.dispose();
  return svg;
}

export type SatoriElement = Parameters<typeof satori>[0];

export async function renderSatoriSvg(
  element: SatoriElement,
  options: SatoriOptions,
): Promise<string> {
  return await satori(element, options);
}

export async function renderSvgToPng(
  svg: string,
  outPath: string,
  options: ResvgRenderOptions & { readonly widthPx?: number | undefined } = {},
): Promise<{ readonly width: number; readonly height: number; readonly bytes: number }> {
  const { widthPx, ...rest } = options;
  const resvgOpts: ResvgRenderOptions = {
    ...rest,
    fitTo:
      rest.fitTo ??
      (widthPx !== undefined ? { mode: "width", value: widthPx } : { mode: "original" }),
  };
  const rendered = new Resvg(svg, resvgOpts).render();
  const pngBuf = rendered.asPng();
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, pngBuf);
  return { width: rendered.width, height: rendered.height, bytes: pngBuf.byteLength };
}
