import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { LionReportError, buildReport, checkReport, startDevServer } from "../core/index.ts";
import type { ReportLang } from "../core/index.ts";
import { formatCliJsonEnvelope, formatCliSuccessText } from "./cli-format.ts";
import type { ReportService } from "./service.ts";

export interface CliIo {
  readonly stdout?: ((chunk: string) => void) | undefined;
  readonly stderr?: ((chunk: string) => void) | undefined;
  readonly cwd?: string | undefined;
  readonly signal?: AbortSignal | undefined;
}

export interface SharedReportFlags {
  readonly alt?: string | undefined;
  readonly theme?: string | undefined;
  readonly template?: string | undefined;
  readonly config?: string | undefined;
  readonly json?: boolean | undefined;
}

export interface BuildFlags extends SharedReportFlags {
  readonly output?: string | undefined;
  readonly lang?: string | undefined;
  readonly toc?: boolean | undefined;
  readonly noToc?: boolean | undefined;
  readonly keepFailed?: string | undefined;
}

export interface DevFlags {
  readonly alt?: string | undefined;
  readonly port?: string | undefined;
  readonly theme?: string | undefined;
  readonly template?: string | undefined;
  readonly open?: boolean | undefined;
  readonly noPlayground?: boolean | undefined;
}

export function parseLangOption(lang: string | undefined): ReportLang | undefined {
  if (lang === undefined || lang === "zh" || lang === "en") return lang;
  throw new LionReportError({
    code: "invalid-option",
    exitCode: 2,
    message: `Invalid --lang value "${lang}"; expected "zh" or "en".`,
  });
}

function parsePort(portText: string | undefined): number | undefined {
  if (portText === undefined) return undefined;
  if (!/^\d+$/.test(portText) || Number(portText) > 65_535) {
    throw new LionReportError({
      code: "invalid-option",
      exitCode: 2,
      message: `Invalid --port value "${portText}"; expected an integer between 0 and 65535.`,
    });
  }
  return Number(portText);
}

function resolveMaybe(cwd: string, target: string | undefined): string | undefined {
  return target === undefined ? undefined : resolve(cwd, target);
}

function openBrowser(url: string): void {
  const [cmd, args]: [string, string[]] =
    process.platform === "darwin"
      ? ["open", [url]]
      : process.platform === "win32"
        ? ["cmd", ["/c", "start", "", url]]
        : ["xdg-open", [url]];
  const child = spawn(cmd, args, { detached: true, stdio: "ignore" });
  child.on("error", () => undefined);
  child.unref();
}

async function waitForShutdown(signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return;
  await new Promise<void>((resolveStop) => {
    const done = (): void => {
      signal?.removeEventListener("abort", done);
      process.off("SIGINT", done);
      process.off("SIGTERM", done);
      resolveStop();
    };
    signal?.addEventListener("abort", done, { once: true });
    process.once("SIGINT", done);
    process.once("SIGTERM", done);
  });
}

export async function runBuildCommand(input: {
  readonly entry: string;
  readonly options: BuildFlags;
  readonly cwd: string;
  readonly report: ReportService;
}): Promise<string> {
  const { entry, options, cwd, report } = input;
  const startedAt = Date.now();
  if (options.toc === true && options.noToc === true) {
    throw new LionReportError({
      code: "conflicting-options",
      exitCode: 2,
      message: "Cannot specify both --toc and --no-toc.",
    });
  }
  const result = await buildReport({
    entryPath: resolve(cwd, entry),
    altPath: resolveMaybe(cwd, options.alt),
    outputPath: options.output === "-" ? "-" : resolveMaybe(cwd, options.output),
    theme: options.theme,
    template: options.template,
    lang: parseLangOption(options.lang),
    toc: options.toc === true ? true : options.noToc === true ? false : undefined,
    configPath: resolveMaybe(cwd, options.config),
    keepFailedPath: resolveMaybe(cwd, options.keepFailed),
    projectRoot: cwd,
    pluginAssets: report.getPluginAssets(),
    pluginPrimitives: report.getPluginPrimitives(),
  });
  const summary = `${result.outputPath} (${result.bytes} B, ${result.lang}, ${result.theme}/${result.template})`;
  if (options.json === true) {
    return formatCliJsonEnvelope({
      ok: true,
      command: "build",
      exitCode: 0,
      summary,
      output: {
        path: result.outputPath,
        bytes: result.bytes,
        lang: result.lang,
        theme: result.theme,
        template: result.template,
      },
      diagnostics: result.diagnostics,
      durationMs: Date.now() - startedAt,
    });
  }
  return formatCliSuccessText("build", summary);
}

export async function runCheckCommand(input: {
  readonly entry: string;
  readonly options: SharedReportFlags;
  readonly cwd: string;
  readonly report: ReportService;
}): Promise<string> {
  const { entry, options, cwd, report } = input;
  const startedAt = Date.now();
  const entryPath = resolve(cwd, entry);
  const result = await checkReport({
    entryPath,
    altPath: resolveMaybe(cwd, options.alt),
    theme: options.theme,
    template: options.template,
    configPath: resolveMaybe(cwd, options.config),
    projectRoot: cwd,
    pluginAssets: report.getPluginAssets(),
    pluginPrimitives: report.getPluginPrimitives(),
  });
  const summary = `${entryPath} (${result.lang}, ${result.theme}/${result.template}, ${result.diagnostics.length} warning(s))`;
  if (options.json === true) {
    return formatCliJsonEnvelope({
      ok: true,
      command: "check",
      exitCode: 0,
      summary,
      output: {
        path: entryPath,
        lang: result.lang,
        theme: result.theme,
        template: result.template,
        data: { mediaCount: result.dataUris.length },
      },
      diagnostics: result.diagnostics,
      durationMs: Date.now() - startedAt,
    });
  }
  return formatCliSuccessText("check", summary);
}

export async function runDevCommand(input: {
  readonly entry?: string | undefined;
  readonly options: DevFlags;
  readonly cwd: string;
  readonly report: ReportService;
  readonly io: CliIo;
}): Promise<void> {
  const { entry, options, cwd, report, io } = input;
  const writeStdout = io.stdout ?? ((chunk: string) => process.stdout.write(chunk));
  const handle = await startDevServer({
    entryPath: resolveMaybe(cwd, entry),
    altPath: resolveMaybe(cwd, options.alt),
    port: parsePort(options.port),
    theme: options.theme,
    template: options.template,
    noPlayground: options.noPlayground === true,
    projectRoot: cwd,
    pluginAssets: report.getPluginAssets(),
    pluginPrimitives: report.getPluginPrimitives(),
  });
  try {
    const info =
      options.noPlayground === true
        ? handle.url
        : `${handle.url} (playground: ${handle.playgroundUrl})`;
    writeStdout(`${formatCliSuccessText("dev", info)}\n`);
    if (options.open === true) {
      openBrowser(options.noPlayground === true ? handle.url : handle.playgroundUrl);
    }
    await waitForShutdown(io.signal);
  } finally {
    await handle.stop();
  }
}
