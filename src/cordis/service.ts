import { Service } from "cordis";
import type { Context } from "cordis";
import type {
  ComponentManifest,
  PrimitiveDefinition,
  ResolvedAsset,
  TemplateManifest,
  ThemeManifest,
} from "../core/types.ts";

declare module "cordis" {
  interface Context {
    report: ReportService;
  }
}

export interface ReportPluginContribution {
  readonly assets?: readonly ResolvedAsset[] | undefined;
  readonly primitives?: readonly PrimitiveDefinition[] | undefined;
}

export class ReportService extends Service {
  static readonly provide = "report";

  private readonly assets = new Map<symbol, ResolvedAsset>();
  private readonly primitives = new Map<symbol, PrimitiveDefinition>();

  constructor(ctx: Context, config?: ReportPluginContribution) {
    super(ctx, "report");
    if (config !== undefined) {
      for (const asset of config.assets ?? []) this.registerAsset(asset);
      for (const primitive of config.primitives ?? []) this.registerPrimitive(primitive);
    }
  }

  registerAsset(asset: ResolvedAsset, primitive?: PrimitiveDefinition): () => Promise<void> {
    const assetKey = Symbol(asset.manifest.name);
    const primKey = primitive === undefined ? undefined : Symbol(primitive.name);
    const tier4Asset: ResolvedAsset = { ...asset, tier: 4 };
    return this.ctx.effect(() => {
      this.assets.set(assetKey, tier4Asset);
      if (primKey !== undefined && primitive !== undefined) {
        this.primitives.set(primKey, primitive);
      }
      return () => {
        this.assets.delete(assetKey);
        if (primKey !== undefined) this.primitives.delete(primKey);
      };
    });
  }

  registerTheme(asset: ResolvedAsset<ThemeManifest>): () => Promise<void> {
    return this.registerAsset(asset);
  }

  registerTemplate(asset: ResolvedAsset<TemplateManifest>): () => Promise<void> {
    return this.registerAsset(asset);
  }

  registerComponent(
    asset: ResolvedAsset<ComponentManifest>,
    primitive?: PrimitiveDefinition,
  ): () => Promise<void> {
    return this.registerAsset(asset, primitive);
  }

  registerPrimitive(primitive: PrimitiveDefinition): () => Promise<void> {
    const key = Symbol(primitive.name);
    return this.ctx.effect(() => {
      this.primitives.set(key, primitive);
      return () => {
        this.primitives.delete(key);
      };
    });
  }

  getPluginAssets(): readonly ResolvedAsset[] {
    return [...this.assets.values()];
  }

  getPluginPrimitives(): readonly PrimitiveDefinition[] {
    return [...this.primitives.values()];
  }
}
