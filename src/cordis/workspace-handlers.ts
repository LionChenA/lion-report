import { resolve } from "node:path";
import {
  BUILTIN_COMPONENT_EXAMPLES,
  loadPrimitiveFromComponentAsset,
  primitiveFromStaticDescriptor,
} from "../core/catalog/index.ts";
import {
  LionReportError,
  cleanTempWorkspaces,
  createReportCatalog,
  exportCatalogJsonSchema,
  formatCatalogPrompt,
  initReportWorkspace,
  resolveAssetCatalog,
} from "../core/index.ts";
import type { PrimitiveDefinition, ResolvedAsset } from "../core/index.ts";
import type { InitTemplateName } from "../core/workspace/index.ts";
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

function parseInitTemplate(template: string | undefined): InitTemplateName | undefined {
  if (template === undefined || template === "brief" || template === "research") return template;
  throw new LionReportError({
    code: "invalid-option",
    exitCode: 2,
    message: `Invalid --template value "${template}"; expected "brief" or "research".`,
  });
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
    disableDefaultBuiltinScan: hooks.assetPacks !== undefined,
    pluginAssetPacks: hooks.assetPacks,
    pluginAssets: input.report.getPluginAssets(),
    ignoreEngines,
  });

  const componentPrimitives: PrimitiveDefinition[] = [];
  for (const compAsset of assetCatalog.components.values()) {
    componentPrimitives.push(
      await loadPrimitiveFromComponentAsset(
        compAsset,
        BUILTIN_COMPONENT_EXAMPLES[compAsset.manifest.tagName],
      ),
    );
  }
  const staticPrimitives = (hooks.staticComponents ?? []).map((desc) =>
    primitiveFromStaticDescriptor(desc),
  );
  const servicePrimitives = input.report.getPluginPrimitives();

  const allPrimitives = [...staticPrimitives, ...servicePrimitives, ...componentPrimitives];
  const catalog = createReportCatalog(allPrimitives, {
    allowOverrideNames: new Set(allPrimitives.map((def) => def.name)),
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
}): Promise<string> {
  const startedAt = Date.now();
  const result = await initReportWorkspace({
    targetDir: input.dir === undefined ? input.cwd : resolve(input.cwd, input.dir),
    template: parseInitTemplate(input.options.template),
    lang: parseLangOption(input.options.lang),
    force: input.options.force === true,
  });
  const summary = `scaffolded ${result.reportPath} + .lion-report/guide.{zh,en}.mdx (${result.template}, ${result.lang})`;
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
    disableDefaultBuiltinScan: hooks.assetPacks !== undefined,
    pluginAssetPacks: hooks.assetPacks,
    pluginAssets: report.getPluginAssets(),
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
