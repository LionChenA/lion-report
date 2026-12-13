import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export type RenderBackend = "auto" | "keynote" | "soffice";

export interface RenderDeckOptions {
  readonly backend?: RenderBackend | undefined;
  readonly widthPx?: number | undefined;
  readonly pdf2pngSwiftPath?: string | undefined;
}

export interface RenderDeckResult {
  readonly ok: boolean;
  readonly backend: RenderBackend | undefined;
  readonly pages: readonly string[];
  readonly error: string | undefined;
}

async function whichBin(name: string): Promise<string | undefined> {
  try {
    const { stdout } = await execFileAsync("which", [name]);
    const p = stdout.trim();
    return p.length > 0 ? p : undefined;
  } catch {
    return undefined;
  }
}

async function selectBackend(
  requested: RenderBackend,
): Promise<Exclude<RenderBackend, "auto"> | undefined> {
  const hasKeynote = process.platform === "darwin" && existsSync("/Applications/Keynote.app");
  const hasSoffice = (await whichBin("soffice")) !== undefined;
  if (requested === "keynote") return hasKeynote ? "keynote" : undefined;
  if (requested === "soffice") return hasSoffice ? "soffice" : undefined;
  if (hasKeynote) return "keynote";
  if (hasSoffice) return "soffice";
  return undefined;
}

async function exportPdfKeynote(pptxPath: string, pdfPath: string): Promise<void> {
  const script = [
    "on run argv",
    "set inFile to POSIX file (item 1 of argv)",
    "set outFile to POSIX file (item 2 of argv)",
    'tell application "Keynote"',
    "set doc to open inFile",
    "export doc to outFile as PDF",
    "close doc saving no",
    "end tell",
    "end run",
  ].join("\n");
  await execFileAsync("osascript", ["-e", script, resolve(pptxPath), resolve(pdfPath)], {
    timeout: 180_000,
  });
}

async function exportPdfSoffice(pptxPath: string, pdfPath: string): Promise<void> {
  const outDir = join(pdfPath, "..");
  await execFileAsync(
    "soffice",
    ["--headless", "--convert-to", "pdf", "--outdir", outDir, resolve(pptxPath)],
    { timeout: 180_000 },
  );
  const stem = basename(pptxPath).replace(/\.[^.]+$/, "");
  const produced = join(outDir, `${stem}.pdf`);
  if (produced !== pdfPath && existsSync(produced)) {
    await rename(produced, pdfPath);
  }
}

async function rasterizePdf(
  pdfPath: string,
  outDir: string,
  widthPx: number,
  swiftScriptPath?: string,
): Promise<void> {
  for (const name of await readdir(outDir)) {
    if (/^slide_\d+\.png$/.test(name)) await rm(join(outDir, name));
  }
  const swiftBin = await whichBin("swift");
  if (swiftBin && swiftScriptPath && existsSync(swiftScriptPath)) {
    await execFileAsync(swiftBin, [swiftScriptPath, pdfPath, outDir, String(widthPx)], {
      timeout: 120_000,
    });
    return;
  }
  const pdftoppm = await whichBin("pdftoppm");
  if (pdftoppm) {
    await execFileAsync(pdftoppm, ["-png", "-r", "150", pdfPath, join(outDir, "slide")], {
      timeout: 120_000,
    });
    const raw = (await readdir(outDir)).filter((n) => /^slide-\d+\.png$/.test(n)).sort();
    for (let i = 0; i < raw.length; i++) {
      const f = raw[i];
      if (f)
        await rename(join(outDir, f), join(outDir, `slide_${String(i + 1).padStart(2, "0")}.png`));
    }
    return;
  }
  throw new Error("Neither macOS swift (PDFKit) nor pdftoppm is installed");
}

export async function renderDeck(
  pptxPath: string,
  outDir: string,
  options: RenderDeckOptions = {},
): Promise<RenderDeckResult> {
  const requested = options.backend ?? "auto";
  const widthPx = options.widthPx ?? 2000;
  const backend = await selectBackend(requested);
  if (backend === undefined) {
    return {
      ok: false,
      backend: undefined,
      pages: [],
      error: `Requested backend '${requested}' unavailable on this host (Keynote/LibreOffice optional)`,
    };
  }
  await mkdir(outDir, { recursive: true });
  const work = await mkdtemp(join(tmpdir(), "lion-slides-pdf-"));
  const pdfPath = join(work, "deck.pdf");
  try {
    if (backend === "keynote") {
      await exportPdfKeynote(pptxPath, pdfPath);
    } else {
      await exportPdfSoffice(pptxPath, pdfPath);
    }
    await rasterizePdf(pdfPath, outDir, widthPx, options.pdf2pngSwiftPath);
    const pages = (await readdir(outDir))
      .filter((n) => /^slide_\d+\.png$/.test(n))
      .sort()
      .map((n) => resolve(outDir, n));
    return {
      ok: pages.length > 0,
      backend,
      pages,
      error: pages.length > 0 ? undefined : "0 PNG pages produced",
    };
  } catch (err) {
    return {
      ok: false,
      backend,
      pages: [],
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
