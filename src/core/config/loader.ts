import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { LionReportError } from "../errors.ts";
import type { ReportConfig, ReportLang } from "../types.ts";
import { DEFAULT_REPORT_CONFIG, ReportConfigLayerSchema } from "./schema.ts";
import type { ReportConfigOverrides } from "./schema.ts";
import type { ReportFrontmatter } from "../types.ts";

const CONFIG_CODE = "config-invalid";

function configError(message: string, file?: string): LionReportError {
  return new LionReportError({
    code: CONFIG_CODE,
    exitCode: 2,
    message,
    diagnostics: [{ severity: "error", code: CONFIG_CODE, message, file }],
  });
}

function errnoCode(error: unknown): string | undefined {
  if (!(error instanceof Error) || !("code" in error)) return undefined;
  const code: unknown = error.code;
  return typeof code === "string" ? code : undefined;
}

function isConfigObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reads one config.json layer; a missing file yields {} unless required, any other failure is config-invalid. */
async function readConfigLayer(
  filePath: string,
  required: boolean,
): Promise<ReportConfigOverrides> {
  let text: string;
  try {
    text = await readFile(filePath, "utf8");
  } catch (error) {
    if (errnoCode(error) === "ENOENT" && !required) return {};
    if (errnoCode(error) === "ENOENT")
      throw configError(`Config file not found: ${filePath}`, filePath);
    throw configError(
      `Config file unreadable: ${filePath} (${error instanceof Error ? error.message : String(error)})`,
      filePath,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw configError(
      `Malformed JSON in ${filePath}: ${error instanceof Error ? error.message : String(error)}`,
      filePath,
    );
  }
  if (!isConfigObject(parsed))
    throw configError(`Config root must be a JSON object: ${filePath}`, filePath);
  const layer = ReportConfigLayerSchema.safeParse(parsed);
  if (!layer.success) {
    const detail = layer.error.issues
      .map((issue) => `${issue.path.map(String).join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw configError(`Invalid report config in ${filePath} — ${detail}`, filePath);
  }
  return layer.data;
}

function applyLayer(base: ReportConfig, layer: ReportConfigOverrides): ReportConfig {
  const d = layer.defaults;
  const l = layer.limits;
  const p = layer.print;
  return {
    defaults: {
      lang: d?.lang ?? base.defaults.lang,
      template: d?.template ?? base.defaults.template,
      theme: d?.theme ?? base.defaults.theme,
      toc: d?.toc ?? base.defaults.toc,
    },
    limits: {
      maxImageBytes: l?.maxImageBytes ?? base.limits.maxImageBytes,
      maxTotalImageBytes: l?.maxTotalImageBytes ?? base.limits.maxTotalImageBytes,
    },
    themeToggle: layer.themeToggle ?? base.themeToggle,
    print: {
      bilingualMode: p?.bilingualMode ?? base.print.bilingualMode,
      expandDetails: p?.expandDetails ?? base.print.expandDetails,
      forceLight: p?.forceLight ?? base.print.forceLight,
    },
  };
}

export interface LoadReportConfigOptions {
  readonly cliOverrides?: ReportConfigOverrides | undefined;
  readonly explicitConfigPath?: string | undefined;
  readonly projectRoot?: string | undefined;
  readonly userConfigDir?: string | undefined;
}

/**
 * Merges 4-level precedence: CLI flags > project .lion-report/config.json
 * > user ~/.config/lion-report/config.json > built-in defaults. When
 * explicitConfigPath is set it replaces both discovered file layers.
 */
export async function loadReportConfig(
  options: LoadReportConfigOptions = {},
): Promise<ReportConfig> {
  let config = DEFAULT_REPORT_CONFIG;
  if (options.explicitConfigPath !== undefined) {
    config = applyLayer(config, await readConfigLayer(options.explicitConfigPath, true));
  } else {
    const userDir = options.userConfigDir ?? join(homedir(), ".config", "lion-report");
    const projectRoot = options.projectRoot ?? process.cwd();
    config = applyLayer(config, await readConfigLayer(join(userDir, "config.json"), false));
    config = applyLayer(
      config,
      await readConfigLayer(join(projectRoot, ".lion-report", "config.json"), false),
    );
  }
  return applyLayer(config, options.cliOverrides ?? {});
}

export interface CliBuildFlags {
  readonly lang?: ReportLang | undefined;
  readonly template?: string | undefined;
  readonly theme?: string | undefined;
  readonly toc?: boolean | undefined;
}

export interface EffectiveBuildOptions {
  readonly lang: ReportLang;
  readonly template: string;
  readonly theme: string;
  readonly toc: boolean;
}

export interface EffectiveBuildOptionsInput {
  readonly cli?: CliBuildFlags | undefined;
  readonly frontmatter?: ReportFrontmatter | undefined;
  readonly config: ReportConfig;
  readonly templateDefaultToc?: boolean | undefined;
}

export function resolveEffectiveBuildOptions(
  input: EffectiveBuildOptionsInput,
): EffectiveBuildOptions {
  const { cli, frontmatter, config } = input;
  return {
    lang: cli?.lang ?? frontmatter?.lang ?? config.defaults.lang,
    template: cli?.template ?? frontmatter?.template ?? config.defaults.template,
    theme: cli?.theme ?? frontmatter?.theme ?? config.defaults.theme,
    toc: cli?.toc ?? frontmatter?.toc ?? config.defaults.toc ?? input.templateDefaultToc ?? false,
  };
}
