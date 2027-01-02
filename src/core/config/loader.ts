import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { verifyEngineCompatibility } from "../assets/semver.ts";
import { LionReportError } from "../errors.ts";
import { canonicalizeBcp47 } from "../i18n/index.ts";
import type { Diagnostic, ReportConfig, ReportFrontmatter, ReportLang } from "../types.ts";
import { DEFAULT_REPORT_CONFIG, ReportConfigLayerSchema, UserCliPrefsSchema } from "./schema.ts";
import type { ReportConfigOverrides, UserCliPrefs } from "./schema.ts";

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

interface LoadedLayer {
  readonly exists: boolean;
  readonly filePath: string;
  readonly data: ReportConfigOverrides;
}

async function readConfigLayer(filePath: string, required: boolean): Promise<LoadedLayer> {
  let text: string;
  try {
    text = await readFile(filePath, "utf8");
  } catch (error) {
    if (errnoCode(error) === "ENOENT" && !required) {
      return { exists: false, filePath, data: {} };
    }
    if (errnoCode(error) === "ENOENT") {
      throw configError(`Config file not found: ${filePath}`, filePath);
    }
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
  if (!isConfigObject(parsed)) {
    throw configError(`Config root must be a JSON object: ${filePath}`, filePath);
  }

  // Validate raw `defaults.lang` directly via `canonicalizeBcp47` first so malformed BCP-47 tags
  // surface the canonical `lang-invalid` (exit 2) code when specifically invalid.
  const rawDefaults = parsed["defaults"];
  if (isConfigObject(rawDefaults) && typeof rawDefaults["lang"] === "string") {
    canonicalizeBcp47(rawDefaults["lang"], `${filePath} defaults.lang`);
  }

  const layer = ReportConfigLayerSchema.safeParse(parsed);
  if (!layer.success) {
    const detail = layer.error.issues
      .map((issue) => `${issue.path.map(String).join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw configError(`Invalid report config in ${filePath} — ${detail}`, filePath);
  }
  return { exists: true, filePath, data: layer.data };
}

function applyLayer(
  base: ReportConfig,
  layer: ReportConfigOverrides,
  fromProjectOrExplicitFile: boolean,
): ReportConfig {
  const d = layer.defaults;
  const f = layer.features;
  const l = layer.limits;
  const p = layer.print;
  const explicitThemeConfigured =
    base.explicitThemeConfigured === true || (fromProjectOrExplicitFile && d?.theme !== undefined);

  return {
    schemaVersion: layer.schemaVersion ?? base.schemaVersion,
    root: layer.root ?? base.root,
    engines: layer.engines ?? base.engines,
    defaults: {
      lang: d?.lang ?? base.defaults.lang,
      template: d?.template ?? base.defaults.template,
      theme: d?.theme ?? base.defaults.theme,
      toc: d?.toc ?? base.defaults.toc,
    },
    features: {
      shiki: f?.shiki ?? base.features.shiki,
      katex: f?.katex !== undefined ? f.katex : base.features.katex,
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
    plugins: layer.plugins ?? base.plugins,
    registries:
      layer.registries !== undefined
        ? { ...(base.registries ?? {}), ...layer.registries }
        : base.registries,
    explicitThemeConfigured,
  };
}

/**
 * Discovers project `.lion-report/config.json` layers walking upward from `startDir`.
 * Presence of `.lion-report/config.json` implies `"root": true` — upward walk stops immediately
 * unless that file explicitly specifies `"root": false`.
 */
export async function discoverHermeticConfigChain(startDir: string): Promise<{
  readonly resolvedProjectRoot: string;
  readonly layersBottomUp: readonly LoadedLayer[];
}> {
  const foundTopDown: Array<{ readonly dir: string; readonly layer: LoadedLayer }> = [];
  let current = resolve(startDir);

  while (true) {
    const candidate = join(current, ".lion-report", "config.json");
    const loaded = await readConfigLayer(candidate, false);
    if (loaded.exists) {
      foundTopDown.push({ dir: current, layer: loaded });
      if (loaded.data.root !== false) {
        break;
      }
    }
    const parent = dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }

  const nearestProjectRoot = foundTopDown[0]?.dir ?? resolve(startDir);
  const layersBottomUp = [...foundTopDown].reverse().map((entry) => entry.layer);
  return { resolvedProjectRoot: nearestProjectRoot, layersBottomUp };
}

export interface LoadReportConfigOptions {
  readonly cliOverrides?: ReportConfigOverrides | undefined;
  readonly explicitConfigPath?: string | undefined;
  readonly projectRoot?: string | undefined;
  readonly ignoreEngines?: boolean | undefined;
}

export interface LoadedReportConfigResult {
  readonly config: ReportConfig;
  readonly resolvedProjectRoot: string;
  readonly warnings: readonly Diagnostic[];
}

/**
 * Hermetic 3-level build config loader (`D-05` Verdict 5):
 * `CLI overrides > project .lion-report/config.json (implicit root:true) > built-in defaults`.
 * Never reads `~/.config/lion-report/config.json`.
 */
export async function loadReportConfigWithMeta(
  options: LoadReportConfigOptions = {},
): Promise<LoadedReportConfigResult> {
  let config = DEFAULT_REPORT_CONFIG;
  const startRoot = resolve(options.projectRoot ?? process.cwd());
  let resolvedProjectRoot = startRoot;
  const warnings: Diagnostic[] = [];

  if (options.explicitConfigPath !== undefined) {
    const explicit = await readConfigLayer(resolve(options.explicitConfigPath), true);
    if (explicit.data.engines !== undefined) {
      warnings.push(
        ...verifyEngineCompatibility({
          label: explicit.filePath,
          engines: explicit.data.engines,
          file: explicit.filePath,
          ignoreEngines: options.ignoreEngines,
        }),
      );
    }
    config = applyLayer(config, explicit.data, true);
  } else {
    const discovered = await discoverHermeticConfigChain(startRoot);
    resolvedProjectRoot = discovered.resolvedProjectRoot;
    for (const layer of discovered.layersBottomUp) {
      if (layer.data.engines !== undefined) {
        warnings.push(
          ...verifyEngineCompatibility({
            label: layer.filePath,
            engines: layer.data.engines,
            file: layer.filePath,
            ignoreEngines: options.ignoreEngines,
          }),
        );
      }
      config = applyLayer(config, layer.data, true);
    }
  }

  if (options.cliOverrides !== undefined) {
    config = applyLayer(config, options.cliOverrides, false);
  }

  return { config, resolvedProjectRoot, warnings };
}

export async function loadReportConfig(
  options: LoadReportConfigOptions = {},
): Promise<ReportConfig> {
  const { config } = await loadReportConfigWithMeta(options);
  return config;
}

/**
 * Reads non-output CLI/dev preferences and `init` seeds from `~/.config/lion-report/config.json`.
 * Never influences `buildReport()` or `checkReport()` outputs.
 */
export async function loadUserCliPrefs(userConfigDir?: string): Promise<UserCliPrefs> {
  const dir = userConfigDir ?? join(homedir(), ".config", "lion-report");
  const filePath = join(dir, "config.json");
  let text: string;
  try {
    text = await readFile(filePath, "utf8");
  } catch (error) {
    if (errnoCode(error) === "ENOENT") return {};
    throw configError(
      `User CLI config unreadable: ${filePath} (${error instanceof Error ? error.message : String(error)})`,
      filePath,
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw configError(
      `Malformed JSON in user CLI config ${filePath}: ${error instanceof Error ? error.message : String(error)}`,
      filePath,
    );
  }

  const result = UserCliPrefsSchema.safeParse(parsed);
  if (!result.success) {
    const detail = result.error.issues
      .map((issue) => `${issue.path.map(String).join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw configError(
      `Invalid user CLI preferences in ${filePath} (only uiLang, dev, and init seeds are allowed) — ${detail}`,
      filePath,
    );
  }
  return result.data;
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
  readonly templateDefaultTheme?: string | undefined;
}

/**
 * Resolves effective build options:
 * - `lang`: `CLI --lang > Frontmatter.lang > project config defaults.lang > "en"`
 * - `template`: `CLI --template > Frontmatter.template > project config defaults.template > "brief"`
 * - `theme`: `CLI --theme > Frontmatter.theme > explicit project config defaults.theme > TemplateManifest.defaultTheme > "editorial"`
 * - `toc`: `CLI --toc/--no-toc > Frontmatter.toc > project config defaults.toc > TemplateManifest.defaultToc > false`
 */
export function resolveEffectiveBuildOptions(
  input: EffectiveBuildOptionsInput,
): EffectiveBuildOptions {
  const { cli, frontmatter, config } = input;
  const rawLang = cli?.lang ?? frontmatter?.lang ?? config.defaults.lang;
  const lang = canonicalizeBcp47(rawLang);
  const template = cli?.template ?? frontmatter?.template ?? config.defaults.template;
  const theme =
    cli?.theme ??
    frontmatter?.theme ??
    (config.explicitThemeConfigured === true
      ? config.defaults.theme
      : (input.templateDefaultTheme ?? config.defaults.theme));
  const toc =
    cli?.toc ?? frontmatter?.toc ?? config.defaults.toc ?? input.templateDefaultToc ?? false;

  return { lang, template, theme, toc };
}
