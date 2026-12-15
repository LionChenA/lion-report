import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Context, ValidationError } from "cordis";
import type { Component, Fiber } from "cordis";
import { LionReportError } from "../core/errors.ts";
import type { PipelineHooks } from "../core/plugins/types.ts";
import type {
  Diagnostic,
  PrimitiveDefinition,
  ReportConfig,
  ResolvedAsset,
} from "../core/types.ts";
import { builtinAssetsPlugin } from "./plugins/builtin-assets.ts";
import { builtinKatexPlugin } from "./plugins/builtin-katex.ts";
import { builtinShikiPlugin } from "./plugins/builtin-shiki.ts";
import { devWorkbenchPlugin } from "./plugins/dev-workbench.ts";
import { ReportService } from "./service.ts";

export type PluginModuleLoader = (
  specifierOrPath: string,
  options?: { readonly isReload?: boolean | undefined },
) => Promise<Record<string, unknown>>;

export interface CordisPluginHostOptions {
  readonly projectRoot: string;
  readonly ctx?: Context | undefined;
  readonly report?: ReportService | undefined;
  readonly builtinAssetsDir?: string | undefined;
  readonly devMode?: boolean | undefined;
  readonly noPlayground?: boolean | undefined;
  readonly moduleLoader?: PluginModuleLoader | undefined;
}

interface NormalizedPluginEntry {
  readonly key: string;
  readonly rawSpec: string;
  readonly resolvedFilePath?: string | undefined;
  readonly loadTarget: string;
  readonly config: Readonly<Record<string, unknown>> | undefined;
  readonly configJson: string;
}

interface MountedExternalPlugin {
  entry: NormalizedPluginEntry;
  component: Component;
  fiber: Fiber;
}

function isLocalPathSpec(spec: string): boolean {
  return (
    spec.startsWith("./") ||
    spec.startsWith("../") ||
    spec.startsWith("/") ||
    spec.startsWith("file://") ||
    /^[A-Za-z]:[\\/]/.test(spec)
  );
}

function resolvePackageEntryFromNodeModules(spec: string, startDir: string): string | undefined {
  let current = resolve(startDir);
  while (true) {
    const candidateDir = join(current, "node_modules", spec);
    const pkgJsonPath = join(candidateDir, "package.json");
    if (existsSync(pkgJsonPath)) {
      try {
        const pkg = JSON.parse(readFileSync(pkgJsonPath, "utf8")) as {
          readonly exports?: unknown;
          readonly module?: unknown;
          readonly main?: unknown;
        };
        const exp = pkg.exports;
        let relEntry: string | undefined;
        if (typeof exp === "string") {
          relEntry = exp;
        } else if (typeof exp === "object" && exp !== null) {
          const rootExport = "." in exp ? (exp as Record<string, unknown>)["."] : exp;
          if (typeof rootExport === "string") {
            relEntry = rootExport;
          } else if (typeof rootExport === "object" && rootExport !== null) {
            const rec = rootExport as Record<string, unknown>;
            const imp = rec["import"] ?? rec["default"];
            if (typeof imp === "string") {
              relEntry = imp;
            } else if (
              typeof imp === "object" &&
              imp !== null &&
              typeof (imp as Record<string, unknown>)["default"] === "string"
            ) {
              relEntry = (imp as Record<string, string>)["default"];
            }
          }
        }
        if (relEntry === undefined && typeof pkg.module === "string") {
          relEntry = pkg.module;
        }
        if (relEntry === undefined && typeof pkg.main === "string") {
          relEntry = pkg.main;
        }
        if (relEntry !== undefined) {
          const abs = resolve(candidateDir, relEntry);
          if (existsSync(abs)) return abs;
        }
      } catch {
        // Fall through to createRequire resolution.
      }
    }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return undefined;
}

function resolvePluginLoadTarget(
  rawSpec: string,
  projectRoot: string,
): { readonly resolvedFilePath?: string | undefined; readonly loadTarget: string } {
  if (isLocalPathSpec(rawSpec)) {
    const absPath = rawSpec.startsWith("file://")
      ? fileURLToPath(rawSpec)
      : isAbsolute(rawSpec)
        ? resolve(rawSpec)
        : resolve(projectRoot, rawSpec);
    if (!existsSync(absPath)) {
      const message = `Cordis plugin file not found: ${absPath} (from "${rawSpec}")`;
      throw new LionReportError({
        code: "plugin-not-found",
        exitCode: 2,
        message,
        hint: 'Verify the plugin path in .lion-report/config.json under "plugins".',
        diagnostics: [{ severity: "error", code: "plugin-not-found", message, file: absPath }],
      });
    }
    return { resolvedFilePath: absPath, loadTarget: absPath };
  }

  const fromNodeModules = resolvePackageEntryFromNodeModules(rawSpec, projectRoot);
  if (fromNodeModules !== undefined) {
    return { resolvedFilePath: fromNodeModules, loadTarget: fromNodeModules };
  }

  try {
    const req = createRequire(join(projectRoot, "__lr_plugin_host__.js"));
    const resolved = req.resolve(rawSpec);
    return {
      resolvedFilePath: existsSync(resolved) ? resolved : undefined,
      loadTarget: resolved,
    };
  } catch {
    return { resolvedFilePath: undefined, loadTarget: rawSpec };
  }
}

function extractCordisComponent(mod: unknown, rawSpec: string): Component {
  if (typeof mod !== "object" || mod === null) {
    throw new LionReportError({
      code: "plugin-invalid",
      exitCode: 2,
      message: `Plugin "${rawSpec}" did not evaluate to a valid ES module namespace.`,
    });
  }
  const record = mod as Record<string, unknown>;
  const candidate = record["default"] ?? mod;
  if (typeof candidate === "function") {
    return candidate as Component;
  }
  if (
    typeof candidate === "object" &&
    candidate !== null &&
    typeof (candidate as { readonly apply?: unknown }).apply === "function"
  ) {
    return candidate as Component;
  }
  const message = `Plugin "${rawSpec}" must export a Cordis plugin function/class or { apply(ctx, config) } object (via default or module export).`;
  throw new LionReportError({
    code: "plugin-invalid",
    exitCode: 2,
    message,
    diagnostics: [{ severity: "error", code: "plugin-invalid", message }],
  });
}

function isModuleNotFoundError(err: unknown, rawSpec: string, loadTarget: string): boolean {
  if (!(err instanceof Error)) return false;
  const code = "code" in err ? String((err as { readonly code?: unknown }).code) : "";
  if (code === "ERR_MODULE_NOT_FOUND" || code === "MODULE_NOT_FOUND") {
    return err.message.includes(rawSpec) || err.message.includes(loadTarget);
  }
  return (
    err.message.includes(`Cannot find package '${rawSpec}'`) ||
    err.message.includes(`Cannot find module '${rawSpec}'`) ||
    err.message.includes(`Cannot find module '${loadTarget}'`)
  );
}

function mapCordisMountError(err: unknown, rawSpec: string): never {
  if (err instanceof LionReportError) {
    throw err;
  }
  if (ValidationError.is(err)) {
    const diagnostics: Diagnostic[] = err.issues.map((issue) => {
      const pathStr =
        issue.path !== undefined && issue.path.length > 0
          ? ValidationError.formatPath(issue.path)
          : "";
      const prefix = pathStr.length > 0 ? `${pathStr}: ` : "";
      return {
        severity: "error",
        code: "plugin-config-invalid",
        message: `Plugin "${rawSpec}" config invalid — ${prefix}${issue.message}`,
      };
    });
    const message =
      diagnostics[0]?.message ?? `Plugin "${rawSpec}" configuration failed schema validation.`;
    throw new LionReportError({
      code: "plugin-config-invalid",
      exitCode: 2,
      message,
      hint: `Fix the configuration tuple for "${rawSpec}" in .lion-report/config.json.`,
      diagnostics,
    });
  }
  throw err instanceof Error ? err : new Error(String(err));
}

/**
 * Manages the full Cordis 4 `ctx.use()` lifecycle for built-in capabilities (`builtinAssetsPlugin`,
 * `builtinShikiPlugin`, `builtinKatexPlugin`, dev-only `devWorkbenchPlugin`) and external
 * `config.plugins[]` entries with transactional `report.batch()` Fiber hot-reload.
 */
export class CordisPluginHost {
  readonly ctx: Context;
  readonly report: ReportService;

  private readonly ownsContext: boolean;
  private readonly projectRoot: string;
  private readonly builtinAssetsDir?: string | undefined;
  private readonly devMode: boolean;
  private readonly noPlayground: boolean;
  private moduleLoader?: PluginModuleLoader | undefined;
  private reloadCounter = 0;

  private builtinAssetsFiber?: Fiber | undefined;
  private builtinShikiFiber?: Fiber | undefined;
  private builtinKatexFiber?: Fiber | undefined;
  private activeKatexMode?: "htmlAndMathml" | "mathml" | undefined;
  private devWorkbenchFiber?: Fiber | undefined;

  private readonly externalPlugins = new Map<string, MountedExternalPlugin>();

  constructor(options: CordisPluginHostOptions) {
    this.projectRoot = resolve(options.projectRoot);
    this.ownsContext = options.ctx === undefined;
    this.ctx = options.ctx ?? new Context();
    this.report = options.report ?? new ReportService(this.ctx);
    this.builtinAssetsDir = options.builtinAssetsDir;
    this.devMode = options.devMode === true;
    this.noPlayground = options.noPlayground === true;
    this.moduleLoader = options.moduleLoader;
  }

  setModuleLoader(loader: PluginModuleLoader | undefined): void {
    this.moduleLoader = loader;
  }

  private async importPluginModule(
    entry: NormalizedPluginEntry,
    isReload: boolean,
  ): Promise<Component> {
    try {
      let mod: unknown;
      if (this.moduleLoader !== undefined) {
        mod = await this.moduleLoader(entry.loadTarget, { isReload });
      } else if (entry.resolvedFilePath !== undefined) {
        const baseHref = pathToFileURL(entry.resolvedFilePath).href;
        const href = isReload
          ? `${baseHref}?lr_reload=${String((this.reloadCounter += 1))}`
          : baseHref;
        mod = (await import(href)) as unknown;
      } else {
        mod = (await import(entry.loadTarget)) as unknown;
      }
      return extractCordisComponent(mod, entry.rawSpec);
    } catch (err) {
      if (err instanceof LionReportError) {
        throw err;
      }
      if (isModuleNotFoundError(err, entry.rawSpec, entry.loadTarget)) {
        const message = `Cordis plugin "${entry.rawSpec}" could not be resolved from ${this.projectRoot}`;
        throw new LionReportError({
          code: "plugin-not-found",
          exitCode: 2,
          message,
          hint: `Install "${entry.rawSpec}" in your project or check its path in .lion-report/config.json.`,
          diagnostics: [{ severity: "error", code: "plugin-not-found", message }],
        });
      }
      throw err;
    }
  }

  private async mountExternalComponent(
    component: Component,
    config: Readonly<Record<string, unknown>> | undefined,
    rawSpec: string,
  ): Promise<Fiber> {
    try {
      const fiber =
        config === undefined
          ? this.ctx.registry.use(component)
          : this.ctx.registry.use(component, config);
      return await fiber.await();
    } catch (err) {
      mapCordisMountError(err, rawSpec);
    }
  }

  private normalizeConfigPlugins(config: ReportConfig): readonly NormalizedPluginEntry[] {
    const entries: NormalizedPluginEntry[] = [];
    const seenCounts = new Map<string, number>();

    for (const item of config.plugins) {
      const rawSpec = typeof item === "string" ? item : item[0];
      const rawCfg = typeof item === "string" ? undefined : item[1];
      const resolved = resolvePluginLoadTarget(rawSpec, this.projectRoot);
      const baseId = resolved.resolvedFilePath ?? rawSpec;
      const count = (seenCounts.get(baseId) ?? 0) + 1;
      seenCounts.set(baseId, count);
      const key = count === 1 ? baseId : `${baseId}#${String(count)}`;

      entries.push({
        key,
        rawSpec,
        resolvedFilePath: resolved.resolvedFilePath,
        loadTarget: resolved.loadTarget,
        config: rawCfg,
        configJson: JSON.stringify(rawCfg ?? null),
      });
    }
    return entries;
  }

  /**
   * Synchronizes all built-in and `config.plugins[]` Cordis Fibers with `config` inside a single
   * `report.batch()` transaction.
   */
  async syncWithConfig(config: ReportConfig): Promise<void> {
    const desiredExternal = this.normalizeConfigPlugins(config);
    const desiredKeys = new Set(desiredExternal.map((e) => e.key));

    // Pre-import any newly added plugins before mutating active Fibers so missing/broken modules
    // fail cleanly without tearing down healthy state first.
    const preloadedComponents = new Map<string, Component>();
    for (const entry of desiredExternal) {
      if (!this.externalPlugins.has(entry.key)) {
        preloadedComponents.set(entry.key, await this.importPluginModule(entry, false));
      }
    }

    await this.report.batch(async () => {
      // 1. Built-in pure-data Tier-4 assets (`builtinAssetsPlugin`)
      if (this.builtinAssetsFiber === undefined) {
        this.builtinAssetsFiber = await this.ctx.use(builtinAssetsPlugin, {
          builtinAssetsDir: this.builtinAssetsDir,
        });
      }

      // 2. Built-in Shiki (`config.features.shiki`)
      if (config.features.shiki) {
        if (this.builtinShikiFiber === undefined) {
          this.builtinShikiFiber = await this.ctx.use(builtinShikiPlugin, {});
        }
      } else if (this.builtinShikiFiber !== undefined) {
        await this.builtinShikiFiber.dispose();
        this.builtinShikiFiber = undefined;
      }

      // 3. Built-in KaTeX (`config.features.katex`)
      if (config.features.katex !== false) {
        if (this.builtinKatexFiber === undefined) {
          this.builtinKatexFiber = await this.ctx.use(builtinKatexPlugin, {
            output: config.features.katex,
          });
          this.activeKatexMode = config.features.katex;
        } else if (this.activeKatexMode !== config.features.katex) {
          await this.builtinKatexFiber.update({ output: config.features.katex });
          this.activeKatexMode = config.features.katex;
        }
      } else if (this.builtinKatexFiber !== undefined) {
        await this.builtinKatexFiber.dispose();
        this.builtinKatexFiber = undefined;
        this.activeKatexMode = undefined;
      }

      // 4. Dev-only Workbench (`devMode && !noPlayground`)
      if (this.devMode && !this.noPlayground) {
        if (this.devWorkbenchFiber === undefined) {
          this.devWorkbenchFiber = await this.ctx.use(devWorkbenchPlugin, {});
        }
      } else if (this.devWorkbenchFiber !== undefined) {
        await this.devWorkbenchFiber.dispose();
        this.devWorkbenchFiber = undefined;
      }

      // 5. Dispose removed external plugins
      for (const [key, mounted] of [...this.externalPlugins.entries()]) {
        if (!desiredKeys.has(key)) {
          await mounted.fiber.dispose();
          this.externalPlugins.delete(key);
        }
      }

      // 6. Update or mount external `config.plugins[]`
      for (const entry of desiredExternal) {
        const existing = this.externalPlugins.get(entry.key);
        if (existing !== undefined) {
          if (existing.entry.configJson !== entry.configJson) {
            try {
              await existing.fiber.update(entry.config ?? {});
              await existing.fiber.await();
              existing.entry = entry;
            } catch (err) {
              mapCordisMountError(err, entry.rawSpec);
            }
          }
          continue;
        }

        const component =
          preloadedComponents.get(entry.key) ?? (await this.importPluginModule(entry, false));
        const fiber = await this.mountExternalComponent(component, entry.config, entry.rawSpec);
        this.externalPlugins.set(entry.key, { entry, component, fiber });
      }
    });
  }

  /**
   * Reloads a local on-disk Cordis plugin module edited during `dev`, swapping its Fiber atomically
   * inside `report.batch()` so old `ctx.effect()` registrations are disposed and new ones acquired
   * in a single coalesced cycle.
   */
  async reloadLocalPlugin(changedFilePath: string): Promise<boolean> {
    const absTarget = resolve(changedFilePath);
    const matching = [...this.externalPlugins.values()].filter(
      (item) => item.entry.resolvedFilePath === absTarget,
    );
    if (matching.length === 0) {
      return false;
    }

    const reloaded = new Map<string, Component>();
    for (const mounted of matching) {
      reloaded.set(mounted.entry.key, await this.importPluginModule(mounted.entry, true));
    }

    await this.report.batch(async () => {
      for (const mounted of matching) {
        const nextComponent = reloaded.get(mounted.entry.key);
        if (nextComponent === undefined) continue;
        await mounted.fiber.dispose();
        const nextFiber = await this.mountExternalComponent(
          nextComponent,
          mounted.entry.config,
          mounted.entry.rawSpec,
        );
        this.externalPlugins.set(mounted.entry.key, {
          entry: mounted.entry,
          component: nextComponent,
          fiber: nextFiber,
        });
      }
    });

    return true;
  }

  /**
   * Returns all resolved local plugin file paths currently mounted so Vite's `server.watcher`
   * can watch them for hot-reload.
   */
  getWatchedPluginFiles(): readonly string[] {
    const paths = new Set<string>();
    for (const mounted of this.externalPlugins.values()) {
      if (mounted.entry.resolvedFilePath !== undefined) {
        paths.add(mounted.entry.resolvedFilePath);
      }
    }
    return [...paths].sort();
  }

  getHooks(): PipelineHooks {
    return this.report.toPipelineHooks();
  }

  getPluginAssets(): readonly ResolvedAsset[] {
    return this.report.getPluginAssets();
  }

  getPluginPrimitives(): readonly PrimitiveDefinition[] {
    return this.report.getPluginPrimitives();
  }

  async dispose(): Promise<void> {
    if (this.ownsContext) {
      await this.ctx.fiber.dispose();
      this.externalPlugins.clear();
      return;
    }
    await this.report.batch(async () => {
      for (const mounted of this.externalPlugins.values()) {
        await mounted.fiber.dispose();
      }
      this.externalPlugins.clear();
      await this.devWorkbenchFiber?.dispose();
      await this.builtinKatexFiber?.dispose();
      await this.builtinShikiFiber?.dispose();
      await this.builtinAssetsFiber?.dispose();
      this.devWorkbenchFiber = undefined;
      this.builtinKatexFiber = undefined;
      this.builtinShikiFiber = undefined;
      this.builtinAssetsFiber = undefined;
    });
  }
}
