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
import { basename, dirname, extname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { isMainThread } from "node:worker_threads";
import { build } from "astro";
import mdxIntegration from "@astrojs/mdx";
import { LionReportError } from "../errors.ts";
import type { Diagnostic, GuardResult } from "../types.ts";
import { guardSingleFile } from "../guard/index.ts";
import { checkReport } from "./preflight.ts";
import type { CheckReportOptions, CheckReportResult } from "./preflight.ts";
import { createVirtualReportPlugin } from "./virtual-mdx-plugin.ts";
import type { VirtualDocState } from "./virtual-mdx-plugin.ts";
import { createHeadingIdHastPlugin } from "./mdx-preprocess.ts";
import { loadSatteriFactory } from "./satteri.ts";
import { errnoStyleCode } from "./fs-utils.ts";

const ASTRO_HOST_ROOT = fileURLToPath(new URL("../../renderer/astro", import.meta.url));

export { ASTRO_HOST_ROOT };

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

let buildMutex: Promise<void> = Promise.resolve();

async function runInIsolatedBuildCwd<T>(targetCwd: string, run: () => Promise<T>): Promise<T> {
  const prev = buildMutex;
  let release: (() => void) | undefined;
  buildMutex = new Promise<void>((r) => {
    release = r;
  });
  await prev;
  const originalCwd = process.cwd();
  try {
    if (isMainThread) process.chdir(targetCwd);
    return await run();
  } finally {
    if (isMainThread) process.chdir(originalCwd);
    release?.();
  }
}

function defaultOutputPath(entryPath: string): string {
  const extension = extname(entryPath);
  const stem = basename(entryPath, extension);
  return join(dirname(entryPath), `${stem}.html`);
}

export function toVirtualState(result: CheckReportResult, workDir: string): VirtualDocState {
  const componentPaths: Record<string, string> = {};
  for (const def of result.catalog.list()) {
    const asset = result.assetCatalog.components.get(def.name);
    if (asset !== undefined) componentPaths[def.name] = asset.entryPath;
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
    primaryPrefix: bilingual ? result.lang : undefined,
    altPrefix: bilingual ? result.altLang : undefined,
    tracker: result.mediaTracker,
    context: result.context,
    templatePath: result.templateAsset.entryPath,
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
  const projectRoot = resolve(callerCwd, options.projectRoot ?? callerCwd);
  const entryPath = resolve(callerCwd, options.entryPath);
  const altPath = options.altPath === undefined ? undefined : resolve(callerCwd, options.altPath);
  const configPath =
    options.configPath === undefined ? undefined : resolve(callerCwd, options.configPath);
  const outputPath =
    options.outputPath === undefined
      ? defaultOutputPath(entryPath)
      : resolve(callerCwd, options.outputPath);
  const keepFailedPath =
    options.keepFailedPath === undefined ? undefined : resolve(callerCwd, options.keepFailedPath);

  const result = await checkReport({
    ...options,
    entryPath,
    altPath,
    configPath,
    projectRoot,
  });
  result.mediaTracker.usedTotalBytes = 0;

  const tmpJobDir = await realpath(
    await mkdtemp(join(tmpdir(), `lion-report-job-${process.pid}-`)),
  );
  try {
    const workDir = join(tmpJobDir, "work");
    await mkdir(workDir, { recursive: true });
    await writeFile(join(workDir, "primary.mdx"), result.primary.source);
    await writeFile(
      join(workDir, "alt.mdx"),
      result.alt?.source ?? "Alternative document placeholder.\n",
    );
    const boundState = toVirtualState(result, workDir);
    const outDir = join(tmpJobDir, "out");
    const satteri = await loadSatteriFactory();

    await runInIsolatedBuildCwd(tmpJobDir, () =>
      build({
        root: ASTRO_HOST_ROOT,
        outDir,
        cacheDir: join(tmpJobDir, "cache"),
        output: "static",
        logLevel: "error",
        integrations: [mdxIntegration()],
        markdown: {
          processor: satteri({
            hastPlugins: [createHeadingIdHastPlugin({ bilingual: result.context.bilingual })],
          }),
        },
        build: { inlineStylesheets: "always" },
        vite: {
          cacheDir: join(tmpJobDir, "vite-cache"),
          plugins: [createVirtualReportPlugin(() => boundState)],
        },
      }),
    );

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
    const html = await readFile(guard.htmlPath);
    await mkdir(dirname(outputPath), { recursive: true });
    const stagingPath = join(dirname(outputPath), `.${basename(outputPath)}.tmp-${process.pid}`);
    await writeFile(stagingPath, html);
    try {
      await rename(stagingPath, outputPath);
    } catch (error) {
      if (errnoStyleCode(error) !== "EXDEV") throw error;
      await copyFile(stagingPath, outputPath);
      await unlink(stagingPath);
    }
    return {
      outputPath,
      bytes: html.byteLength,
      lang: result.lang,
      theme: result.theme,
      template: result.template,
      diagnostics: result.diagnostics,
      guard,
    };
  } finally {
    await rm(tmpJobDir, { recursive: true, force: true });
  }
}
