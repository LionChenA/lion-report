import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CliSyntaxError } from "@cordisjs/cli";
import type { Cli } from "@cordisjs/cli";
import type { Context } from "cordis";
import { LionReportError } from "../core/errors.ts";
import type { Diagnostic } from "../core/types.ts";
import {
  auditDeck,
  auditRasterImage,
  buildSlideDeck,
  dumpSlideText,
  injectNotesMasterIdLst,
  inspectPptx,
  renderDeck,
  validatePptxPackage,
  verifySpecFile,
} from "../slides/index.ts";
import type { RenderBackend } from "../slides/index.ts";
import { formatCliJsonEnvelope, formatCliSuccessText } from "./cli-format.ts";
import type { CliIo } from "./report-handlers.ts";

export interface SlidesPluginConfig {
  readonly cli: Cli;
  readonly io?: CliIo | undefined;
}

function nonEmpty(flag: string): (value: string) => string {
  return (value: string) => {
    if (typeof value !== "string" || value.length === 0) {
      throw new CliSyntaxError(`missing value for ${flag}`);
    }
    return value;
  };
}

function splitList(raw: string | undefined): string[] {
  if (raw === undefined || raw.trim().length === 0) return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function parseNumberOpt(raw: string | undefined, fallback: number, name: string): number {
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (Number.isNaN(n) || n < 0) {
    throw new LionReportError({
      code: "invalid-option",
      exitCode: 2,
      message: `Invalid ${name} value "${raw}"`,
    });
  }
  return n;
}

function defaultPdf2PngSwift(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidate = resolve(here, "../slides/pdf2png.swift");
  if (existsSync(candidate)) return candidate;
  return "";
}

export function registerSlidesCommands(cli: Cli, io: CliIo = {}): void {
  const cwd = resolve(io.cwd ?? process.cwd());

  cli.command("slides", "Slides & PPTX production plugin (Node 24 + @office-kit/pptx)");

  cli
    .command("slides.verify <spec>", "Verify SLIDES_TEXT.md goals, WPM, and truth decimals")
    .option("--max-slide-words [n]", "Maximum visible words per slide", {
      type: nonEmpty("--max-slide-words"),
    })
    .option("--max-wpm [n]", "Maximum WPM per script track", { type: nonEmpty("--max-wpm") })
    .option("--max-talk-sec [n]", "Maximum total talk seconds", {
      type: nonEmpty("--max-talk-sec"),
    })
    .option("--truth [paths]", "Comma-separated truth JSON paths", { type: nonEmpty("--truth") })
    .option("--allow-numbers [nums]", "Comma-separated allowed decimals", {
      type: nonEmpty("--allow-numbers"),
    })
    .option("--forbid [patterns]", "Comma-separated forbidden regexes", {
      type: nonEmpty("--forbid"),
    })
    .option("--json", "Emit JSON envelope")
    .action(async ({ options }, spec) => {
      const startedAt = Date.now();
      const specPath = resolve(cwd, spec);
      if (!existsSync(specPath)) {
        throw new LionReportError({
          code: "missing-input",
          exitCode: 2,
          message: `Spec file not found: ${specPath}`,
        });
      }
      const res = await verifySpecFile(specPath, {
        maxSlideWords: parseNumberOpt(options.maxSlideWords, 60, "--max-slide-words"),
        maxWpm: parseNumberOpt(options.maxWpm, 115, "--max-wpm"),
        maxTalkSec: parseNumberOpt(options.maxTalkSec, 0, "--max-talk-sec"),
        truthPaths: splitList(options.truth).map((p) => resolve(cwd, p)),
        allowNumbers: splitList(options.allowNumbers),
        forbidPatterns: splitList(options.forbid),
      });
      if (!res.ok) {
        const diagnostics: Diagnostic[] = res.diagnostics.map((d) => ({
          severity: "error",
          code: d.code,
          message: `${d.page}: ${d.message}`,
          hint: d.fix,
        }));
        throw new LionReportError({
          code: "slides-spec-invalid",
          exitCode: 1,
          message: `${res.diagnostics.length} spec check failure(s)`,
          diagnostics,
          hint: res.diagnostics[0]?.fix,
        });
      }
      const summary = `${res.mainPages} main + ${res.backupPages} backup pages valid (max ${res.maxOnSlideWords} words/slide)`;
      if (options.json) {
        return formatCliJsonEnvelope({
          ok: true,
          command: "slides verify",
          exitCode: 0,
          summary,
          durationMs: Date.now() - startedAt,
        });
      }
      return formatCliSuccessText("slides verify", summary);
    });

  cli
    .command(
      "slides.audit-fig <target>",
      "Audit slide PNG/JPG figures for 300-DPI dimensions and contrast",
    )
    .option("--expect-in [wxh]", "Expected slot inches WxH", { type: nonEmpty("--expect-in") })
    .option("--dpi [n]", "Target DPI (default 300)", { type: nonEmpty("--dpi") })
    .option("--min-width-px [n]", "Minimum width px (default 800)", {
      type: nonEmpty("--min-width-px"),
    })
    .option("--json", "Emit JSON envelope")
    .action(async ({ options }, target) => {
      const startedAt = Date.now();
      const targetPath = resolve(cwd, target);
      if (!existsSync(targetPath)) {
        throw new LionReportError({
          code: "missing-input",
          exitCode: 2,
          message: `Figure target not found: ${targetPath}`,
        });
      }
      const dpi = parseNumberOpt(options.dpi, 300, "--dpi");
      const minWidthPx = parseNumberOpt(options.minWidthPx, 800, "--min-width-px");
      let expectedPx: readonly [number, number] | undefined;
      if (options.expectIn !== undefined) {
        const parts = options.expectIn.toLowerCase().split("x");
        const w = Number(parts[0]);
        const h = Number(parts[1]);
        if (parts.length !== 2 || Number.isNaN(w) || Number.isNaN(h)) {
          throw new LionReportError({
            code: "invalid-option",
            exitCode: 2,
            message: `Invalid --expect-in "${options.expectIn}"; expected WxH such as 12.03x3.85`,
          });
        }
        expectedPx = [Math.round(w * dpi), Math.round(h * dpi)];
      }
      const files: string[] = [];
      const entries =
        existsSync(targetPath) &&
        (await import("node:fs/promises")).stat(targetPath).then((s) => s.isDirectory());
      if (await entries) {
        for (const name of (await readdir(targetPath)).sort()) {
          if (/\.(png|jpg|jpeg)$/i.test(name)) files.push(join(targetPath, name));
        }
      } else {
        files.push(targetPath);
      }
      const allDiags = [];
      for (const f of files) {
        allDiags.push(...(await auditRasterImage(f, { expectedPx, minWidthPx })));
      }
      if (allDiags.length > 0) {
        throw new LionReportError({
          code: "slides-figure-invalid",
          exitCode: 1,
          message: `${allDiags.length} figure audit failure(s)`,
          diagnostics: allDiags.map((d) => ({
            severity: "error",
            code: d.code,
            message: `${d.target}: ${d.message}`,
            hint: d.fix,
          })),
          hint: allDiags[0]?.fix,
        });
      }
      const summary = `${files.length} figure(s) passed dimension & contrast gates`;
      if (options.json) {
        return formatCliJsonEnvelope({
          ok: true,
          command: "slides audit-fig",
          exitCode: 0,
          summary,
          durationMs: Date.now() - startedAt,
        });
      }
      return formatCliSuccessText("slides audit-fig", summary);
    });

  cli
    .command(
      "slides.audit-pptx <pptx>",
      "Audit PPTX geometry, Keynote notesMaster, typography, and truth parity",
    )
    .option("--fix-keynote", "Inject <p:notesMasterIdLst> when missing")
    .option("--min-body-pt [n]", "Minimum body font pt (default 15)", {
      type: nonEmpty("--min-body-pt"),
    })
    .option("--min-caption-pt [n]", "Minimum caption font pt (default 10)", {
      type: nonEmpty("--min-caption-pt"),
    })
    .option("--allowed-pts [pts]", "Comma-separated allowed font sizes", {
      type: nonEmpty("--allowed-pts"),
    })
    .option("--max-table-rows [n]", "Maximum rows per table (default 8)", {
      type: nonEmpty("--max-table-rows"),
    })
    .option("--max-ar-pct [n]", "Maximum image aspect ratio distortion % (default 0.5)", {
      type: nonEmpty("--max-ar-pct"),
    })
    .option("--skip-slides [nums]", "Comma-separated 1-based slide numbers to skip", {
      type: nonEmpty("--skip-slides"),
    })
    .option("--spec [path]", "SLIDES_TEXT.md path for parity check", { type: nonEmpty("--spec") })
    .option("--truth [paths]", "Comma-separated truth JSON paths", { type: nonEmpty("--truth") })
    .option("--allow-numbers [nums]", "Comma-separated allowed decimals", {
      type: nonEmpty("--allow-numbers"),
    })
    .option("--forbid [patterns]", "Comma-separated forbidden regexes", {
      type: nonEmpty("--forbid"),
    })
    .option("--json", "Emit JSON envelope")
    .action(async ({ options }, pptx) => {
      const startedAt = Date.now();
      const pptxPath = resolve(cwd, pptx);
      if (!existsSync(pptxPath)) {
        throw new LionReportError({
          code: "missing-input",
          exitCode: 2,
          message: `PPTX not found: ${pptxPath}`,
        });
      }
      const patched = options.fixKeynote ? await injectNotesMasterIdLst(pptxPath) : false;
      const deck = await inspectPptx(pptxPath);
      const minBodyPt = parseNumberOpt(options.minBodyPt, 15, "--min-body-pt");
      const diags = await auditDeck(deck, {
        minBodyPt,
        minCaptionPt: parseNumberOpt(options.minCaptionPt, 10, "--min-caption-pt"),
        allowedPts: splitList(options.allowedPts).map(Number),
        maxTableRows: parseNumberOpt(options.maxTableRows, 8, "--max-table-rows"),
        maxArPct: parseNumberOpt(options.maxArPct, 0.5, "--max-ar-pct"),
        skipSlides: splitList(options.skipSlides).map(Number),
        specPath: options.spec ? resolve(cwd, options.spec) : undefined,
        truthPaths: splitList(options.truth).map((p) => resolve(cwd, p)),
        allowNumbers: splitList(options.allowNumbers),
        forbidPatterns: splitList(options.forbid),
      });
      if (diags.length > 0) {
        throw new LionReportError({
          code: "slides-audit-failed",
          exitCode: 1,
          message: `${diags.length} PPTX audit failure(s)`,
          diagnostics: diags.map((d) => ({
            severity: "error",
            code: d.code,
            message: `${d.slide}: ${d.message}`,
            hint: d.fix,
          })),
          hint: diags[0]?.fix,
        });
      }
      const patchNote = patched ? ", injected notesMasterIdLst" : "";
      const summary = `${deck.slides.length} slides clean (0 overlaps, 0 AR distortion, body >= ${minBodyPt.toFixed(1)}pt${patchNote})`;
      if (options.json) {
        return formatCliJsonEnvelope({
          ok: true,
          command: "slides audit-pptx",
          exitCode: 0,
          summary,
          output: { path: pptxPath },
          durationMs: Date.now() - startedAt,
        });
      }
      return formatCliSuccessText("slides audit-pptx", summary);
    });

  cli
    .command(
      "slides.validate <pptx>",
      "Validate PPTX OOXML package, XML well-formedness, and relationships",
    )
    .option("--schemas [dir]", "Optional OOXML XSD schemas directory", {
      type: nonEmpty("--schemas"),
    })
    .option("--json", "Emit JSON envelope")
    .action(async ({ options }, pptx) => {
      const startedAt = Date.now();
      const pptxPath = resolve(cwd, pptx);
      const res = await validatePptxPackage(pptxPath, {
        schemasDir: options.schemas ? resolve(cwd, options.schemas) : undefined,
      });
      if (!res.ok) {
        throw new LionReportError({
          code: "slides-ooxml-invalid",
          exitCode: 1,
          message: `${res.diagnostics.length} OOXML validation error(s)`,
          diagnostics: res.diagnostics.map((d) => ({
            severity: "error",
            code: d.code,
            message: `${d.part}: ${d.message}`,
          })),
        });
      }
      const summary = `${res.checkedXmlFiles} XML parts valid${res.xsdChecked ? " + XSD checked" : ""}`;
      if (options.json) {
        return formatCliJsonEnvelope({
          ok: true,
          command: "slides validate",
          exitCode: 0,
          summary,
          output: { path: pptxPath },
          durationMs: Date.now() - startedAt,
        });
      }
      return formatCliSuccessText("slides validate", summary);
    });

  cli
    .command(
      "slides.render <pptx>",
      "Render PPTX slides to PNGs via optional macOS Keynote or LibreOffice",
    )
    .option("-o, --output [dir]", "Output PNG directory", { type: nonEmpty("-o, --output") })
    .option("--backend [name]", "Render backend (auto | keynote | soffice)", {
      type: nonEmpty("--backend"),
    })
    .option("--width-px [n]", "PNG target width in pixels (default 2000)", {
      type: nonEmpty("--width-px"),
    })
    .option("--swift [path]", "Path to pdf2png.swift helper", { type: nonEmpty("--swift") })
    .option("--json", "Emit JSON envelope")
    .action(async ({ options }, pptx) => {
      const startedAt = Date.now();
      const pptxPath = resolve(cwd, pptx);
      if (!existsSync(pptxPath)) {
        throw new LionReportError({
          code: "missing-input",
          exitCode: 2,
          message: `PPTX not found: ${pptxPath}`,
        });
      }
      const outDir = resolve(cwd, options.output ?? "rendered");
      const backend = (options.backend ?? "auto") as RenderBackend;
      if (backend !== "auto" && backend !== "keynote" && backend !== "soffice") {
        throw new LionReportError({
          code: "invalid-option",
          exitCode: 2,
          message: `Invalid --backend "${backend}"; expected auto | keynote | soffice`,
        });
      }
      const res = await renderDeck(pptxPath, outDir, {
        backend,
        widthPx: parseNumberOpt(options.widthPx, 2000, "--width-px"),
        pdf2pngSwiftPath: options.swift ? resolve(cwd, options.swift) : defaultPdf2PngSwift(),
      });
      if (!res.ok) {
        throw new LionReportError({
          code: "slides-render-failed",
          exitCode: 1,
          message: res.error ?? "Slide rendering failed",
          hint: "Run on macOS with Keynote permission or install LibreOffice (soffice)",
        });
      }
      const summary = `${res.pages.length} pages rendered to ${outDir} (backend=${res.backend})`;
      if (options.json) {
        return formatCliJsonEnvelope({
          ok: true,
          command: "slides render",
          exitCode: 0,
          summary,
          output: { path: outDir },
          durationMs: Date.now() - startedAt,
        });
      }
      return formatCliSuccessText("slides render", summary);
    });

  cli
    .command("slides.text <pptx>", "Dump slide text, tables, images, and speaker notes as Markdown")
    .action(async (_, pptx) => {
      const pptxPath = resolve(cwd, pptx);
      if (!existsSync(pptxPath)) {
        throw new LionReportError({
          code: "missing-input",
          exitCode: 2,
          message: `PPTX not found: ${pptxPath}`,
        });
      }
      return await dumpSlideText(pptxPath);
    });

  cli
    .command("slides.build <spec>", "Build fixed-slot 16:9 PPTX directly from SLIDES_TEXT.md")
    .option("-o, --output [path]", "Output .pptx path", { type: nonEmpty("-o, --output") })
    .option("--cover [path]", "Optional Page 0 cover template .pptx", { type: nonEmpty("--cover") })
    .option("--assets-dir [dir]", "Directory containing figure PNGs", {
      type: nonEmpty("--assets-dir"),
    })
    .option("--fix-keynote", "Inject <p:notesMasterIdLst> after saving")
    .option("--json", "Emit JSON envelope")
    .action(async ({ options }, spec) => {
      const startedAt = Date.now();
      const specPath = resolve(cwd, spec);
      if (!existsSync(specPath)) {
        throw new LionReportError({
          code: "missing-input",
          exitCode: 2,
          message: `Spec file not found: ${specPath}`,
        });
      }
      const outputPath = resolve(cwd, options.output ?? "deck.pptx");
      const res = await buildSlideDeck({
        specPath,
        outputPath,
        coverTemplatePath: options.cover ? resolve(cwd, options.cover) : undefined,
        assetsDir: options.assetsDir ? resolve(cwd, options.assetsDir) : undefined,
        fixKeynote: options.fixKeynote,
      });
      const summary = `${res.outputPath} (${res.slides} slides, ${res.bytes} B)`;
      if (options.json) {
        return formatCliJsonEnvelope({
          ok: true,
          command: "slides build",
          exitCode: 0,
          summary,
          output: { path: res.outputPath, bytes: res.bytes },
          durationMs: Date.now() - startedAt,
        });
      }
      return formatCliSuccessText("slides build", summary);
    });
}

export function slidesPlugin(ctx: Context, config: SlidesPluginConfig): void {
  ctx.effect(() => {
    registerSlidesCommands(config.cli, config.io);
    return () => undefined;
  });
}
