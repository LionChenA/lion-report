import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { loadReportConfigWithMeta } from "../core/config/index.ts";
import { canonicalizeBcp47 } from "../core/i18n/index.ts";
import {
  LionReportError,
  buildReport,
  checkReport,
  createDefaultPipelineHooksForConfig,
  startDevServer,
} from "../core/index.ts";
import type { ReportConfig, ReportLang } from "../core/index.ts";
import type { PipelineHooks } from "../core/plugins/types.ts";
import { formatCliJsonEnvelope, formatCliSuccessText } from "./cli-format.ts";
import type { CordisPluginHost } from "./plugin-host.ts";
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
  readonly lang?: string | undefined;
  readonly uiLang?: string | undefined;
  readonly ignoreEngines?: boolean | undefined;
  readonly config?: string | undefined;
  readonly json?: boolean | undefined;
}

export interface BuildFlags extends SharedReportFlags {
  readonly output?: string | undefined;
  readonly toc?: boolean | undefined;
  readonly noToc?: boolean | undefined;
  readonly keepFailed?: string | undefined;
}

export interface DevFlags {
  readonly alt?: string | undefined;
  readonly port?: string | undefined;
  readonly theme?: string | undefined;
  readonly template?: string | undefined;
  readonly lang?: string | undefined;
  readonly uiLang?: string | undefined;
  readonly ignoreEngines?: boolean | undefined;
  readonly config?: string | undefined;
  readonly open?: boolean | undefined;
  readonly noPlayground?: boolean | undefined;
}

export function parseLangOption(lang: string | undefined): ReportLang | undefined {
  if (lang === undefined) return undefined;
  return canonicalizeBcp47(lang, "--lang");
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

export function resolveEffectiveHooks(
  config: ReportConfig,
  report: ReportService,
  host?: CordisPluginHost,
): PipelineHooks {
  if (host !== undefined) {
    return host.getHooks();
  }
  const defaults = createDefaultPipelineHooksForConfig(config);
  const serviceHooks = report.toPipelineHooks();
  return {
    syntaxExtensions: [
      ...(defaults.syntaxExtensions ?? []),
      ...(serviceHooks.syntaxExtensions ?? []),
    ],
    codeBlockRenderers: [
      ...(defaults.codeBlockRenderers ?? []),
      ...(serviceHooks.codeBlockRenderers ?? []),
    ],
    mathRenderers: [...(defaults.mathRenderers ?? []), ...(serviceHooks.mathRenderers ?? [])],
    assetPacks: (serviceHooks.assetPacks ?? []).length > 0 ? serviceHooks.assetPacks : undefined,
    staticComponents: serviceHooks.staticComponents,
    styleOptimizers: serviceHooks.styleOptimizers,
    mediaOptimizers: serviceHooks.mediaOptimizers,
    devServerEnhancer: serviceHooks.devServerEnhancer,
  };
}

export async function syncHostForProject(input: {
  readonly projectRoot: string;
  readonly configPath?: string | undefined;
  readonly ignoreEngines?: boolean | undefined;
  readonly host?: CordisPluginHost | undefined;
}): Promise<ReportConfig> {
  const { config } = await loadReportConfigWithMeta({
    explicitConfigPath: input.configPath,
    projectRoot: input.projectRoot,
    ignoreEngines: input.ignoreEngines,
  });
  if (input.host !== undefined) {
    await input.host.syncWithConfig(config);
  }
  return config;
}

export async function runBuildCommand(input: {
  readonly entry: string;
  readonly options: BuildFlags;
  readonly cwd: string;
  readonly report: ReportService;
  readonly host?: CordisPluginHost | undefined;
}): Promise<string> {
  const { entry, options, cwd, report, host } = input;
  const startedAt = Date.now();
  if (options.toc === true && options.noToc === true) {
    throw new LionReportError({
      code: "conflicting-options",
      exitCode: 2,
      message: "Cannot specify both --toc and --no-toc.",
    });
  }
  const entryPath = resolve(cwd, entry);
  const configPath = resolveMaybe(cwd, options.config);
  const ignoreEngines = options.ignoreEngines === true;
  const config = await syncHostForProject({
    projectRoot: cwd || dirname(entryPath),
    configPath,
    ignoreEngines,
    host,
  });

  const result = await buildReport({
    entryPath,
    altPath: resolveMaybe(cwd, options.alt),
    outputPath: options.output === "-" ? "-" : resolveMaybe(cwd, options.output),
    theme: options.theme,
    template: options.template,
    lang: parseLangOption(options.lang),
    toc: options.toc === true ? true : options.noToc === true ? false : undefined,
    configPath,
    keepFailedPath: resolveMaybe(cwd, options.keepFailed),
    projectRoot: cwd,
    ignoreEngines,
    hooks: resolveEffectiveHooks(config, report, host),
    pluginAssets: report.getPluginAssets(),
    pluginPrimitives: report.getPluginPrimitives(),
  });
  const summary = `${result.outputPath} (${String(result.bytes)} B, ${result.lang}, ${result.theme}/${result.template})`;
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
  readonly host?: CordisPluginHost | undefined;
}): Promise<string> {
  const { entry, options, cwd, report, host } = input;
  const startedAt = Date.now();
  const entryPath = resolve(cwd, entry);
  const configPath = resolveMaybe(cwd, options.config);
  const ignoreEngines = options.ignoreEngines === true;
  const config = await syncHostForProject({
    projectRoot: cwd || dirname(entryPath),
    configPath,
    ignoreEngines,
    host,
  });

  const result = await checkReport({
    entryPath,
    altPath: resolveMaybe(cwd, options.alt),
    theme: options.theme,
    template: options.template,
    lang: parseLangOption(options.lang),
    configPath,
    projectRoot: cwd,
    ignoreEngines,
    hooks: resolveEffectiveHooks(config, report, host),
    pluginAssets: report.getPluginAssets(),
    pluginPrimitives: report.getPluginPrimitives(),
  });
  const summary = `${entryPath} (${result.lang}, ${result.theme}/${result.template}, ${String(result.diagnostics.length)} warning(s))`;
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
  readonly host?: CordisPluginHost | undefined;
}): Promise<void> {
  const { entry, options, cwd, report, io, host } = input;
  const writeStdout = io.stdout ?? ((chunk: string) => process.stdout.write(chunk));
  const handle = await startDevServer({
    entryPath: resolveMaybe(cwd, entry),
    altPath: resolveMaybe(cwd, options.alt),
    port: parsePort(options.port),
    theme: options.theme,
    template: options.template,
    lang: parseLangOption(options.lang),
    uiLang: options.uiLang,
    ignoreEngines: options.ignoreEngines === true,
    configPath: resolveMaybe(cwd, options.config),
    noPlayground: options.noPlayground === true,
    projectRoot: cwd,
    pluginHost: host,
    hooks: host === undefined ? report.toPipelineHooks() : undefined,
    pluginAssets: host === undefined ? report.getPluginAssets() : undefined,
    pluginPrimitives: host === undefined ? report.getPluginPrimitives() : undefined,
  });
  try {
    const info = handle.toolbarEnabled ? `${handle.url} (Dev Workbench)` : handle.url;
    writeStdout(`${formatCliSuccessText("dev", info)}\n`);
    if (options.open === true) {
      openBrowser(handle.url);
    }
    await waitForShutdown(io.signal);
  } finally {
    await handle.stop();
  }
}
