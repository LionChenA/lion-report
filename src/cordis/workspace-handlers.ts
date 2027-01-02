import { resolve } from "node:path";
import { assembleResolvedPrimitiveCatalog } from "../core/catalog/index.ts";
import {
  LionReportError,
  addProjectAssets,
  cleanTempWorkspaces,
  ejectProjectAsset,
  exportCatalogJsonSchema,
  formatCatalogPrompt,
  initReportWorkspace,
  removeProjectAsset,
  resolveAssetCatalog,
  updateProjectAssets,
} from "../core/index.ts";
import type { ResolvedAsset } from "../core/index.ts";
import { formatCliJsonEnvelope, formatCliSuccessText } from "./cli-format.ts";
import type { CordisPluginHost } from "./plugin-host.ts";
import { parseLangOption, resolveEffectiveHooks, syncHostForProject } from "./report-handlers.ts";
import type { ReportService } from "./service.ts";

export interface InitFlags {
  readonly template?: string | undefined;
  readonly lang?: string | undefined;
  readonly uiLang?: string | undefined;
  readonly force?: boolean | undefined;
  readonly json?: boolean | undefined;
}

export async function runCatalogCommand(input: {
  readonly prompt?: boolean | undefined;
  readonly jsonSchema?: boolean | undefined;
  readonly primitive?: string | undefined;
  readonly config?: string | undefined;
  readonly ignoreEngines?: boolean | undefined;
  readonly cwd?: string | undefined;
  readonly report: ReportService;
  readonly host?: CordisPluginHost | undefined;
}): Promise<string> {
  if (input.prompt === true && input.jsonSchema === true) {
    throw new LionReportError({
      code: "conflicting-options",
      exitCode: 2,
      message: "Cannot specify both --prompt and --json-schema.",
    });
  }

  const cwd = resolve(input.cwd ?? process.cwd());
  const configPath = input.config === undefined ? undefined : resolve(cwd, input.config);
  const ignoreEngines = input.ignoreEngines === true;
  const reportConfig = await syncHostForProject({
    projectRoot: cwd,
    configPath,
    ignoreEngines,
    host: input.host,
  });
  const hooks = resolveEffectiveHooks(reportConfig, input.report, input.host);

  const assetCatalog = await resolveAssetCatalog({
    projectRoot: cwd,
    pluginAssetPacks: hooks.assetPacks,
    ignoreEngines,
  });

  const catalog = await assembleResolvedPrimitiveCatalog({
    componentAssets: assetCatalog.components.values(),
    staticComponents: hooks.staticComponents,
  });

  if (input.jsonSchema === true) {
    return JSON.stringify(exportCatalogJsonSchema(catalog, input.primitive), null, 2);
  }
  return formatCatalogPrompt(catalog, input.primitive);
}

export async function runInitCommand(input: {
  readonly dir?: string | undefined;
  readonly options: InitFlags;
  readonly cwd: string;
  readonly userConfigDir?: string | undefined;
}): Promise<string> {
  const startedAt = Date.now();
  const result = await initReportWorkspace({
    targetDir: input.dir === undefined ? input.cwd : resolve(input.cwd, input.dir),
    template: input.options.template,
    lang: parseLangOption(input.options.lang),
    force: input.options.force === true,
    userConfigDir: input.userConfigDir,
  });
  const summary = `scaffolded ${result.reportPath} + ${result.configPath} (${result.template}, ${result.lang})`;
  if (input.options.json === true) {
    return formatCliJsonEnvelope({
      ok: true,
      command: "init",
      exitCode: 0,
      summary,
      output: {
        path: result.reportPath,
        lang: result.lang,
        template: result.template,
        data: result,
      },
      durationMs: Date.now() - startedAt,
    });
  }
  return formatCliSuccessText("init", summary);
}

export async function runAssetsCommand(input: {
  readonly kind?: string | undefined;
  readonly json?: boolean | undefined;
  readonly config?: string | undefined;
  readonly ignoreEngines?: boolean | undefined;
  readonly cwd: string;
  readonly report: ReportService;
  readonly host?: CordisPluginHost | undefined;
}): Promise<string> {
  const startedAt = Date.now();
  const { kind, json, cwd, report, host } = input;
  if (kind !== undefined && kind !== "themes" && kind !== "templates" && kind !== "components") {
    throw new LionReportError({
      code: "invalid-asset-kind",
      exitCode: 2,
      message: `Invalid asset kind "${kind}"; expected themes, templates, or components.`,
    });
  }
  const configPath = input.config === undefined ? undefined : resolve(cwd, input.config);
  const ignoreEngines = input.ignoreEngines === true;
  const reportConfig = await syncHostForProject({
    projectRoot: cwd,
    configPath,
    ignoreEngines,
    host,
  });
  const hooks = resolveEffectiveHooks(reportConfig, report, host);

  const catalog = await resolveAssetCatalog({
    projectRoot: cwd,
    pluginAssetPacks: hooks.assetPacks,
    ignoreEngines,
  });
  const selected: ResolvedAsset[] = [
    ...(kind === undefined || kind === "themes" ? [...catalog.themes.values()] : []),
    ...(kind === undefined || kind === "templates" ? [...catalog.templates.values()] : []),
    ...(kind === undefined || kind === "components" ? [...catalog.components.values()] : []),
  ];
  const entries = selected.map((asset) => ({
    kind: asset.manifest.kind,
    id: asset.id,
    name: asset.shortName,
    version: asset.manifest.version,
    tier: asset.tier,
    ownershipState: asset.ownershipState,
    integrity: asset.integrity,
    dirPath: asset.dirPath,
    files: asset.files,
  }));
  const summary = `${String(entries.length)} ${kind ?? "asset"}(s) resolved`;
  if (json === true) {
    return formatCliJsonEnvelope({
      ok: true,
      command: "assets",
      exitCode: 0,
      summary,
      output: { data: entries },
      diagnostics: catalog.warnings,
      durationMs: Date.now() - startedAt,
    });
  }
  return [
    formatCliSuccessText("assets", summary),
    ...entries.map(
      (item) =>
        `  ${item.kind}\t${item.id}\ttier-${String(item.tier)}\t${item.ownershipState}\t${item.dirPath}`,
    ),
  ].join("\n");
}

export async function runCleanCommand(input: {
  readonly cache?: boolean | undefined;
  readonly json?: boolean | undefined;
}): Promise<string> {
  const startedAt = Date.now();
  const result = await cleanTempWorkspaces({ includeCache: input.cache === true });
  const summary = `removed ${String(result.removedCount)} temp workspace(s)`;
  if (input.json === true) {
    return formatCliJsonEnvelope({
      ok: true,
      command: "clean",
      exitCode: 0,
      summary,
      output: { data: result },
      durationMs: Date.now() - startedAt,
    });
  }
  return formatCliSuccessText("clean", summary);
}

export async function runAddCommand(input: {
  readonly refs: readonly string[];
  readonly config?: string | undefined;
  readonly ignoreEngines?: boolean | undefined;
  readonly force?: boolean | undefined;
  readonly json?: boolean | undefined;
  readonly cwd: string;
  readonly report: ReportService;
  readonly host?: CordisPluginHost | undefined;
}): Promise<string> {
  const startedAt = Date.now();
  const configPath = input.config === undefined ? undefined : resolve(input.cwd, input.config);
  const ignoreEngines = input.ignoreEngines === true;
  const reportConfig = await syncHostForProject({
    projectRoot: input.cwd,
    configPath,
    ignoreEngines,
    host: input.host,
  });
  const hooks = resolveEffectiveHooks(reportConfig, input.report, input.host);

  const result = await addProjectAssets({
    refs: input.refs,
    projectRoot: input.cwd,
    configPath,
    ignoreEngines,
    force: input.force === true,
    pluginAssetPacks: hooks.assetPacks,
  });

  const summary = `installed ${String(result.installed.length)} asset(s) -> ${result.lockPath}`;
  if (input.json === true) {
    return formatCliJsonEnvelope({
      ok: true,
      command: "add",
      exitCode: 0,
      summary,
      output: { path: result.lockPath, data: result },
      diagnostics: result.warnings,
      durationMs: Date.now() - startedAt,
    });
  }
  return [
    formatCliSuccessText("add", summary),
    ...result.installed.map(
      (item) =>
        `  ${item.kind}\t${item.id}@${item.version}${item.transitive ? " (dep)" : ""}\t${item.targetDir}`,
    ),
  ].join("\n");
}

export async function runUpdateCommand(input: {
  readonly assetIds: readonly string[];
  readonly all?: boolean | undefined;
  readonly config?: string | undefined;
  readonly ignoreEngines?: boolean | undefined;
  readonly force?: boolean | undefined;
  readonly json?: boolean | undefined;
  readonly cwd: string;
  readonly report: ReportService;
  readonly host?: CordisPluginHost | undefined;
}): Promise<string> {
  const startedAt = Date.now();
  const configPath = input.config === undefined ? undefined : resolve(input.cwd, input.config);
  const ignoreEngines = input.ignoreEngines === true;
  const reportConfig = await syncHostForProject({
    projectRoot: input.cwd,
    configPath,
    ignoreEngines,
    host: input.host,
  });
  const hooks = resolveEffectiveHooks(reportConfig, input.report, input.host);

  const result = await updateProjectAssets({
    assetIds: input.assetIds,
    all: input.all === true,
    projectRoot: input.cwd,
    configPath,
    ignoreEngines,
    force: input.force === true,
    pluginAssetPacks: hooks.assetPacks,
  });

  const summary = `updated ${String(result.updated.length)} asset(s) -> ${result.lockPath}`;
  if (input.json === true) {
    return formatCliJsonEnvelope({
      ok: true,
      command: "update",
      exitCode: 0,
      summary,
      output: { path: result.lockPath, data: result },
      diagnostics: result.warnings,
      durationMs: Date.now() - startedAt,
    });
  }
  return [
    formatCliSuccessText("update", summary),
    ...result.updated.map(
      (item) => `  ${item.kind}\t${item.id}@${item.version}\t${item.targetDir}`,
    ),
  ].join("\n");
}

export async function runRemoveCommand(input: {
  readonly assetId: string;
  readonly config?: string | undefined;
  readonly force?: boolean | undefined;
  readonly json?: boolean | undefined;
  readonly cwd: string;
  readonly report: ReportService;
  readonly host?: CordisPluginHost | undefined;
}): Promise<string> {
  const startedAt = Date.now();
  const configPath = input.config === undefined ? undefined : resolve(input.cwd, input.config);
  const reportConfig = await syncHostForProject({
    projectRoot: input.cwd,
    configPath,
    ignoreEngines: false,
    host: input.host,
  });
  const hooks = resolveEffectiveHooks(reportConfig, input.report, input.host);

  const result = await removeProjectAsset({
    assetId: input.assetId,
    projectRoot: input.cwd,
    configPath,
    force: input.force === true,
    pluginAssetPacks: hooks.assetPacks,
  });

  const summary = `removed ${result.kind} ${result.id} (${result.removedDir})`;
  if (input.json === true) {
    return formatCliJsonEnvelope({
      ok: true,
      command: "remove",
      exitCode: 0,
      summary,
      output: { path: result.removedDir, data: result },
      durationMs: Date.now() - startedAt,
    });
  }
  return formatCliSuccessText("remove", summary);
}

export async function runAssetsEjectCommand(input: {
  readonly assetId: string | undefined;
  readonly config?: string | undefined;
  readonly ignoreEngines?: boolean | undefined;
  readonly json?: boolean | undefined;
  readonly cwd: string;
  readonly report: ReportService;
  readonly host?: CordisPluginHost | undefined;
}): Promise<string> {
  if (input.assetId === undefined || input.assetId.trim().length === 0) {
    throw new LionReportError({
      code: "invalid-option",
      exitCode: 2,
      message: "Missing <assetId> argument for `lion-report assets eject <assetId>`.",
      hint: "Example: `lion-report assets eject @lion-report/editorial`.",
    });
  }

  const startedAt = Date.now();
  const configPath = input.config === undefined ? undefined : resolve(input.cwd, input.config);
  const ignoreEngines = input.ignoreEngines === true;
  const reportConfig = await syncHostForProject({
    projectRoot: input.cwd,
    configPath,
    ignoreEngines,
    host: input.host,
  });
  const hooks = resolveEffectiveHooks(reportConfig, input.report, input.host);

  const result = await ejectProjectAsset({
    assetId: input.assetId,
    projectRoot: input.cwd,
    configPath,
    ignoreEngines,
    pluginAssetPacks: hooks.assetPacks,
  });

  const summary = `ejected ${result.kind} ${result.id} (${result.previousState} -> local) at ${result.targetDir}`;
  if (input.json === true) {
    return formatCliJsonEnvelope({
      ok: true,
      command: "assets",
      exitCode: 0,
      summary,
      output: { path: result.targetDir, data: result },
      durationMs: Date.now() - startedAt,
    });
  }
  return formatCliSuccessText("assets eject", summary);
}
