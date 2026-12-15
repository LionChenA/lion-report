import type { IncomingMessage, ServerResponse } from "node:http";
import type { Diagnostic, PrimitiveKind, SlotRule } from "../types.ts";

/**
 * Pure Vanilla extension hook contracts for the `lion-report` compiler & dev server.
 * Zero `cordis` imports (`Core-Shell 1A` invariant): both `src/cordis/` plugins and
 * `src/bin/vanilla.ts` assemble immutable `PipelineHooks` snapshots over these types.
 */

export interface SyntaxExtension {
  readonly id: string;
  /** When true, `.md` bare-brace escaping preserves `$...$` and `$$...$$` spans before `remarkMdx`. */
  readonly protectMathBracesInMd?: boolean | undefined;
  /** Registers unified/remark parser plugins prior to `remarkMdx`. */
  applyParser(processor: { use: (...args: readonly unknown[]) => unknown }): void;
}

export interface CodeBlockRenderInput {
  readonly code: string;
  readonly lang: string;
  readonly meta?: string | undefined;
  readonly documentLang: string;
  readonly copyLabel: string;
  readonly copiedLabel: string;
  readonly blockIndex: number;
}

export interface CodeBlockRenderOutput {
  readonly html: string;
  readonly css?: string | undefined;
  readonly diagnostics?: readonly Diagnostic[] | undefined;
  /** L1 behavior names emitted inside `html` (e.g. `["copy-code"]`). */
  readonly behaviors?: readonly string[] | undefined;
}

export interface CodeBlockRenderer {
  readonly id: string;
  /** Higher priority runs first; built-in Shiki runs at priority `0`, domain plugins at `>= 10`. */
  readonly priority: number;
  readonly languages: "*" | readonly string[];
  /**
   * Synchronous zero-import fast check used by `lion-report check` to detect unlisted languages
   * without dynamically loading heavy highlighters.
   */
  supportsLanguage?(lang: string): boolean;
  render(
    input: CodeBlockRenderInput,
  ): Promise<CodeBlockRenderOutput | undefined> | CodeBlockRenderOutput | undefined;
}

export interface MathRenderInput {
  readonly tex: string;
  readonly displayMode: boolean;
  readonly nodeIndex: number;
}

export interface MathRenderOutput {
  readonly html: string;
  readonly diagnostics?: readonly Diagnostic[] | undefined;
}

export interface MathRenderer {
  readonly id: string;
  readonly priority: number;
  render(input: MathRenderInput): Promise<MathRenderOutput> | MathRenderOutput;
  /** Called once per compiled document only when >= 1 math node was rendered. */
  collectDocumentCss?(): Promise<string> | string;
}

export interface PluginAssetContribution {
  readonly kind: "theme" | "component" | "template";
  readonly dirPath: string;
  /** Asset tier (`4` for `builtinAssetsPlugin`, `3` default for external Cordis plugins). */
  readonly tier?: 3 | 4 | undefined;
}

export interface StaticComponentDescriptor {
  readonly id: string;
  readonly tagName: string;
  readonly componentKind: PrimitiveKind;
  readonly description: string;
  readonly slots: SlotRule;
  readonly tokens: readonly string[];
  readonly behaviors?: readonly string[] | undefined;
  readonly override?: boolean | undefined;
  readonly jsonSchema: Readonly<Record<string, unknown>>;
  readonly styleCss?: string | undefined;
  render(props: Readonly<Record<string, unknown>>, slotHtml: string): Promise<string> | string;
}

export interface StyleOptimizer {
  readonly id: string;
  readonly priority: number;
  optimize(css: string): Promise<string> | string;
}

export interface MediaOptimizerInput {
  readonly bytes: Uint8Array;
  readonly mime: string;
  readonly ext: string;
  readonly sourcePath: string;
}

export interface MediaOptimizerOutput {
  readonly bytes: Uint8Array;
  readonly mime: string;
}

export interface MediaOptimizer {
  readonly id: string;
  readonly priority: number;
  optimize(input: MediaOptimizerInput): Promise<MediaOptimizerOutput> | MediaOptimizerOutput;
}

export interface DevWorkbenchSnapshot {
  readonly mode: "product" | "guide";
  readonly hasProductEntry: boolean;
  readonly activeTheme: string;
  readonly activeTemplate: string;
  readonly activeLang: string;
  readonly uiLang: string;
  readonly availableThemes: readonly string[];
  readonly availableTemplates: readonly string[];
  readonly availableLangs: readonly string[];
  readonly catalogPrompt: string;
  readonly catalogNames?: readonly string[] | undefined;
  readonly diagnostics: readonly Diagnostic[];
  readonly labels?: Readonly<Record<string, string>> | undefined;
}

export interface DevWorkbenchStatePatch {
  readonly mode?: "product" | "guide" | undefined;
  readonly sourceMode?: "product" | "showcase" | undefined;
  readonly theme?: string | undefined;
  readonly template?: string | undefined;
  readonly lang?: string | undefined;
}

export interface DevServerEnhancerContext {
  getSnapshot(): DevWorkbenchSnapshot;
  applyStatePatch(patch: DevWorkbenchStatePatch): Promise<DevWorkbenchSnapshot>;
}

export interface DevServerEnhancer {
  readonly id: string;
  handleRequest(
    req: IncomingMessage,
    res: ServerResponse,
    ctx: DevServerEnhancerContext,
  ): Promise<boolean> | boolean;
  transformHtml(pureHtml: string, snapshot: DevWorkbenchSnapshot): string;
  broadcastReload(snapshot: DevWorkbenchSnapshot): void;
  dispose(): void;
}

export interface PipelineHooks {
  readonly syntaxExtensions?: readonly SyntaxExtension[] | undefined;
  readonly codeBlockRenderers?: readonly CodeBlockRenderer[] | undefined;
  readonly mathRenderers?: readonly MathRenderer[] | undefined;
  readonly assetPacks?: readonly PluginAssetContribution[] | undefined;
  readonly staticComponents?: readonly StaticComponentDescriptor[] | undefined;
  readonly styleOptimizers?: readonly StyleOptimizer[] | undefined;
  readonly mediaOptimizers?: readonly MediaOptimizer[] | undefined;
  readonly devServerEnhancer?: DevServerEnhancer | undefined;
}
