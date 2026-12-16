import { Service } from "cordis";
import type { Context } from "cordis";
import type {
  CodeBlockRenderer,
  MathRenderer,
  MediaOptimizer,
  PipelineHooks,
  PluginAssetContribution,
  StaticComponentDescriptor,
  StyleOptimizer,
  SyntaxExtension,
} from "../core/plugins/types.ts";

declare module "cordis" {
  interface Context {
    report: ReportService;
  }
}

export interface ReportPluginContribution {
  readonly assetPacks?: readonly PluginAssetContribution[] | undefined;
  readonly syntaxExtensions?: readonly SyntaxExtension[] | undefined;
  readonly codeBlockRenderers?: readonly CodeBlockRenderer[] | undefined;
  readonly mathRenderers?: readonly MathRenderer[] | undefined;
  readonly staticComponents?: readonly StaticComponentDescriptor[] | undefined;
  readonly styleOptimizers?: readonly StyleOptimizer[] | undefined;
  readonly mediaOptimizers?: readonly MediaOptimizer[] | undefined;
}

export class ReportService extends Service {
  static readonly provide = "report";

  private readonly assetPacks = new Map<symbol, PluginAssetContribution>();
  private readonly syntaxExtensions = new Map<symbol, SyntaxExtension>();
  private readonly codeBlockRenderers = new Map<symbol, CodeBlockRenderer>();
  private readonly mathRenderers = new Map<symbol, MathRenderer>();
  private readonly staticComponents = new Map<symbol, StaticComponentDescriptor>();
  private readonly styleOptimizers = new Map<symbol, StyleOptimizer>();
  private readonly mediaOptimizers = new Map<symbol, MediaOptimizer>();

  private batchDepth = 0;
  private dirtyInBatch = false;
  private readonly changeListeners = new Set<() => void>();

  constructor(ctx: Context, config?: ReportPluginContribution) {
    super(ctx, "report");
    if (config !== undefined) {
      for (const pack of config.assetPacks ?? []) this.registerAssetPack(pack);
      for (const ext of config.syntaxExtensions ?? []) this.registerSyntaxExtension(ext);
      for (const renderer of config.codeBlockRenderers ?? []) {
        this.registerCodeBlockRenderer(renderer);
      }
      for (const math of config.mathRenderers ?? []) this.registerMathRenderer(math);
      for (const comp of config.staticComponents ?? []) this.registerStaticComponent(comp);
      for (const style of config.styleOptimizers ?? []) this.registerStyleOptimizer(style);
      for (const media of config.mediaOptimizers ?? []) this.registerMediaOptimizer(media);
    }
  }

  private emitChange(): void {
    for (const listener of [...this.changeListeners]) {
      listener();
    }
  }

  private markChanged(): void {
    if (this.batchDepth > 0) {
      this.dirtyInBatch = true;
      return;
    }
    this.emitChange();
  }

  /**
   * Executes multiple plugin mounts, config updates, or disposals as a single atomic transaction,
   * coalescing all `ctx.effect()` acquire/dispose mutations into at most one `onDidChange` emission.
   */
  async batch<T>(fn: () => Promise<T> | T): Promise<T> {
    this.batchDepth += 1;
    try {
      return await fn();
    } finally {
      this.batchDepth -= 1;
      if (this.batchDepth === 0 && this.dirtyInBatch) {
        this.dirtyInBatch = false;
        this.emitChange();
      }
    }
  }

  onDidChange(listener: () => void): () => void {
    this.changeListeners.add(listener);
    return () => {
      this.changeListeners.delete(listener);
    };
  }

  registerSyntaxExtension(extension: SyntaxExtension): () => Promise<void> {
    const key = Symbol(extension.id);
    return this.ctx.effect(() => {
      this.syntaxExtensions.set(key, extension);
      this.markChanged();
      return () => {
        this.syntaxExtensions.delete(key);
        this.markChanged();
      };
    });
  }

  registerCodeBlockRenderer(renderer: CodeBlockRenderer): () => Promise<void> {
    const key = Symbol(renderer.id);
    return this.ctx.effect(() => {
      this.codeBlockRenderers.set(key, renderer);
      this.markChanged();
      return () => {
        this.codeBlockRenderers.delete(key);
        this.markChanged();
      };
    });
  }

  registerMathRenderer(renderer: MathRenderer): () => Promise<void> {
    const key = Symbol(renderer.id);
    return this.ctx.effect(() => {
      this.mathRenderers.set(key, renderer);
      this.markChanged();
      return () => {
        this.mathRenderers.delete(key);
        this.markChanged();
      };
    });
  }

  registerAssetPack(pack: PluginAssetContribution): () => Promise<void> {
    const key = Symbol(`${pack.kind}:${pack.dirPath}`);
    return this.ctx.effect(() => {
      this.assetPacks.set(key, pack);
      this.markChanged();
      return () => {
        this.assetPacks.delete(key);
        this.markChanged();
      };
    });
  }

  registerAssetPacks(packs: readonly PluginAssetContribution[]): () => Promise<void> {
    const keys = packs.map((pack) => [Symbol(`${pack.kind}:${pack.dirPath}`), pack] as const);
    return this.ctx.effect(() => {
      for (const [key, pack] of keys) {
        this.assetPacks.set(key, pack);
      }
      this.markChanged();
      return () => {
        for (const [key] of keys) {
          this.assetPacks.delete(key);
        }
        this.markChanged();
      };
    });
  }

  registerStaticComponent(descriptor: StaticComponentDescriptor): () => Promise<void> {
    const key = Symbol(descriptor.id);
    return this.ctx.effect(() => {
      this.staticComponents.set(key, descriptor);
      this.markChanged();
      return () => {
        this.staticComponents.delete(key);
        this.markChanged();
      };
    });
  }

  registerStyleOptimizer(optimizer: StyleOptimizer): () => Promise<void> {
    const key = Symbol(optimizer.id);
    return this.ctx.effect(() => {
      this.styleOptimizers.set(key, optimizer);
      this.markChanged();
      return () => {
        this.styleOptimizers.delete(key);
        this.markChanged();
      };
    });
  }

  registerMediaOptimizer(optimizer: MediaOptimizer): () => Promise<void> {
    const key = Symbol(optimizer.id);
    return this.ctx.effect(() => {
      this.mediaOptimizers.set(key, optimizer);
      this.markChanged();
      return () => {
        this.mediaOptimizers.delete(key);
        this.markChanged();
      };
    });
  }

  toPipelineHooks(): PipelineHooks {
    return {
      syntaxExtensions: [...this.syntaxExtensions.values()],
      codeBlockRenderers: [...this.codeBlockRenderers.values()].sort(
        (a, b) => b.priority - a.priority,
      ),
      mathRenderers: [...this.mathRenderers.values()].sort((a, b) => b.priority - a.priority),
      assetPacks: [...this.assetPacks.values()],
      staticComponents: [...this.staticComponents.values()],
      styleOptimizers: [...this.styleOptimizers.values()].sort((a, b) => b.priority - a.priority),
      mediaOptimizers: [...this.mediaOptimizers.values()].sort((a, b) => b.priority - a.priority),
    };
  }
}
