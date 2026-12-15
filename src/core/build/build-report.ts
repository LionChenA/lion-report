import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { LionReportError } from "../errors.ts";
import { guardSingleFile } from "../guard/index.ts";
import { compileCheckedReportToHtml } from "../render/compile-report.ts";
import type { Diagnostic, GuardResult } from "../types.ts";
import { errnoStyleCode } from "./fs-utils.ts";
import { checkReport } from "./preflight.ts";
import type { CheckReportOptions, CheckReportResult } from "./preflight.ts";
import type { VirtualDocState } from "./virtual-mdx-plugin.ts";

/** Transitional constant retained solely for `dev-server.ts` compilation until M2-C removes Astro. */
export const ASTRO_HOST_ROOT = fileURLToPath(new URL("../../renderer/astro", import.meta.url));

export interface BuildReportOptions extends CheckReportOptions {
  readonly outputPath?: string | undefined;
  readonly keepFailedPath?: string | undefined;
}

export interface BuildReportResult {
  readonly outputPath: string;
  readonly bytes: number;
  readonly lang: string;
  readonly theme: string;
  readonly template: string;
  readonly diagnostics: readonly Diagnostic[];
  readonly guard: GuardResult;
}

function defaultOutputPath(entryPath: string): string {
  const extension = extname(entryPath);
  const stem = basename(entryPath, extension);
  return join(dirname(entryPath), `${stem}.html`);
}

/** Transitional adapter retained solely so `dev-server.ts` typechecks until M2-C replaces it. */
export function toVirtualState(result: CheckReportResult, workDir: string): VirtualDocState {
  const componentPaths: Record<string, string> = {};
  for (const def of result.catalog.list()) {
    const asset = result.assetCatalog.components.get(def.name);
    if (asset !== undefined) componentPaths[def.name] = join(asset.dirPath, "template.liquid");
  }
  const bilingual = result.context.bilingual;
  return {
    primaryAbs: join(workDir, "primary.mdx"),
    altAbs: join(workDir, "alt.mdx"),
    primarySourcePath: result.primary.sourcePath,
    altSourcePath: result.alt?.sourcePath,
    primaryBaseDir: result.primary.dir,
    altBaseDir: result.alt?.dir,
    primaryExt: result.primary.ext,
    altExt: result.alt?.ext,
    primaryPrefix:
      bilingual && (result.lang === "zh" || result.lang === "en") ? result.lang : undefined,
    altPrefix:
      bilingual && (result.altLang === "zh" || result.altLang === "en")
        ? result.altLang
        : undefined,
    tracker: result.mediaTracker,
    context: result.context,
    templatePath: join(result.templateAsset.dirPath, "layout.liquid"),
    componentPaths,
  };
}

export async function buildReport(options: BuildReportOptions): Promise<BuildReportResult> {
  if (options.outputPath === "-") {
    const message = "-o - is not supported: the Single-File Guard requires a real output directory";
    throw new LionReportError({
      code: "invalid-output-path",
      exitCode: 2,
      message,
      diagnostics: [{ severity: "error", code: "invalid-output-path", message }],
    });
  }

  const callerCwd = process.cwd();
  const entryPath = resolve(callerCwd, options.entryPath);
  const projectRoot =
    options.projectRoot === undefined ? undefined : resolve(callerCwd, options.projectRoot);
  const altPath = options.altPath === undefined ? undefined : resolve(callerCwd, options.altPath);
  const configPath =
    options.configPath === undefined ? undefined : resolve(callerCwd, options.configPath);
  const outputPath =
    options.outputPath === undefined
      ? defaultOutputPath(entryPath)
      : resolve(callerCwd, options.outputPath);
  const keepFailedPath =
    options.keepFailedPath === undefined ? undefined : resolve(callerCwd, options.keepFailedPath);

  const checked = await checkReport({
    ...options,
    entryPath,
    altPath,
    configPath,
    projectRoot,
  });

  const compiled = await compileCheckedReportToHtml(checked, checked.hooks);

  const tmpJobDir = await realpath(
    await mkdtemp(join(tmpdir(), `lion-report-job-${String(process.pid)}-`)),
  );
  try {
    const outDir = join(tmpJobDir, "out");
    await mkdir(outDir, { recursive: true });
    await writeFile(join(outDir, "index.html"), compiled.html, "utf8");

    const guard = await guardSingleFile(outDir, { keepFailedPath });
    if (!guard.ok || guard.htmlPath === undefined) {
      throw new LionReportError({
        code: "single-file-guard-failed",
        exitCode: 1,
        message: `Single-File Guard rejected the build artifact in ${outDir}`,
        diagnostics: guard.diagnostics,
        hint: "Pass --keep-failed <path> to inspect the rejected artifact.",
      });
    }

    const htmlBytes = await readFile(guard.htmlPath);
    await mkdir(dirname(outputPath), { recursive: true });
    const stagingPath = join(
      dirname(outputPath),
      `.${basename(outputPath)}.tmp-${String(process.pid)}`,
    );
    await writeFile(stagingPath, htmlBytes);
    try {
      await rename(stagingPath, outputPath);
    } catch (error) {
      if (errnoStyleCode(error) !== "EXDEV") throw error;
      await copyFile(stagingPath, outputPath);
      await unlink(stagingPath);
    }

    return {
      outputPath,
      bytes: htmlBytes.byteLength,
      lang: checked.lang,
      theme: checked.theme,
      template: checked.template,
      diagnostics: compiled.diagnostics,
      guard,
    };
  } finally {
    await rm(tmpJobDir, { recursive: true, force: true });
  }
}
