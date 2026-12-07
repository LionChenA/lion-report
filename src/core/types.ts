import type { z } from "zod";

/**
 * Process exit tiers (S-03): 0 success, 1 domain validation / gate failure,
 * 2 CLI usage / invalid config / missing input, 3 unexpected runtime failure.
 */
export type ExitCode = 0 | 1 | 2 | 3;

export type DiagnosticSeverity = "error" | "warning";

/** 1-based unist-style source location. */
export interface SourcePoint {
  readonly line: number;
  readonly column: number;
  readonly offset?: number | undefined;
}

export interface SourcePosition {
  readonly start: SourcePoint;
  readonly end?: SourcePoint | undefined;
}

/** Structured gate/validation diagnostic shared by check, build, guard, and the CLI JSON envelope. */
export interface Diagnostic {
  readonly severity: DiagnosticSeverity;
  readonly code: string;
  readonly message: string;
  readonly tag?: string | undefined;
  readonly file?: string | undefined;
  readonly line?: number | undefined;
  readonly column?: number | undefined;
  readonly position?: SourcePosition | undefined;
  readonly hint?: string | undefined;
}

export type PrimitiveKind = "block" | "inline";

/** Slot contract of a primitive (S-01): none, markdown, gfm-table, or inline-text. */
export type SlotRule = "none" | "markdown" | "gfm-table" | "inline-text";

/** L4 primitive registered via defineReportPrimitive (S-01); pure Vanilla, zero cordis imports. */
export interface PrimitiveDefinition {
  readonly name: string;
  readonly kind: PrimitiveKind;
  readonly description: string;
  /** .strict() Zod object schema validating the primitive's JSX props. */
  readonly propsSchema: z.ZodType;
  readonly slots: SlotRule;
  /** Renderer-agnostic L1 token dot-paths consumed by this primitive (colors.*, spacing.*, ...). */
  readonly tokens: readonly string[];
  readonly example?: string | undefined;
}

export interface ReportCatalog {
  readonly primitives: ReadonlyMap<string, PrimitiveDefinition>;
  list(): readonly PrimitiveDefinition[];
  get(name: string): PrimitiveDefinition | undefined;
  has(name: string): boolean;
}

export type ReportLang = "zh" | "en";

export type BilingualPrintMode = "active" | "both";

/** 4-level precedence policy layer (S-02), validated by a .strict() Zod schema at the boundary. */
export interface ReportConfig {
  readonly defaults: {
    readonly lang: ReportLang;
    readonly template: string;
    readonly theme: string;
    readonly toc?: boolean | undefined;
  };
  readonly limits: {
    readonly maxImageBytes: number;
    readonly maxTotalImageBytes: number;
  };
  readonly themeToggle: boolean;
  readonly print: {
    readonly bilingualMode: BilingualPrintMode;
    readonly expandDetails: boolean;
    readonly forceLight: boolean;
  };
}

/** Report frontmatter (S-02); only title is required. */
export interface ReportFrontmatter {
  readonly title: string;
  readonly subtitle?: string | undefined;
  readonly lang?: ReportLang | undefined;
  readonly template?: string | undefined;
  readonly theme?: string | undefined;
  readonly date?: string | undefined;
  readonly author?: string | undefined;
  readonly tags?: readonly string[] | undefined;
  readonly summary?: string | undefined;
  readonly toc?: boolean | undefined;
}

/** AssetResolver precedence tier (S-02): 1 CLI > 2 project > 3 user > 4 plugin > 5 built-in. */
export type AssetTier = 1 | 2 | 3 | 4 | 5;

/** manifest.json (schemaVersion 1) for themes: kebab-case name, optional safe relative extraCss. */
export interface ThemeManifest {
  readonly kind: "theme";
  readonly schemaVersion: 1;
  readonly name: string;
  readonly version: string;
  readonly description: string;
  readonly entry: string;
  readonly extraCss?: string | undefined;
}

/** manifest.json for templates: kebab-case name with required defaultToc. */
export interface TemplateManifest {
  readonly kind: "template";
  readonly schemaVersion: 1;
  readonly name: string;
  readonly version: string;
  readonly description: string;
  readonly entry: string;
  readonly defaultToc: boolean;
}

/** manifest.json for components: PascalCase name matching defineReportPrimitive.name. */
export interface ComponentManifest {
  readonly kind: "component";
  readonly schemaVersion: 1;
  readonly name: string;
  readonly version: string;
  readonly description: string;
  readonly entry: string;
  readonly override?: boolean | undefined;
}

export type AssetManifest = ThemeManifest | TemplateManifest | ComponentManifest;

export interface ResolvedAsset<T extends AssetManifest = AssetManifest> {
  readonly manifest: T;
  readonly tier: AssetTier;
  readonly dirPath: string;
  readonly entryPath: string;
  readonly extraCssPath?: string | undefined;
}

/** Single-File Guard verdict (S-03): ok true means the artifact is a pure single file. */
export interface GuardResult {
  readonly ok: boolean;
  readonly htmlPath?: string | undefined;
  readonly bytes?: number | undefined;
  readonly diagnostics: readonly Diagnostic[];
}

export interface CliJsonEnvelope {
  readonly ok: boolean;
  readonly command: string;
  readonly exitCode: ExitCode;
  readonly summary: string;
  readonly output?:
    | {
        readonly path?: string | undefined;
        readonly bytes?: number | undefined;
        readonly lang?: string | undefined;
        readonly theme?: string | undefined;
        readonly template?: string | undefined;
        readonly data?: unknown;
      }
    | undefined;
  readonly diagnostics: readonly Diagnostic[];
  readonly metrics?:
    | {
        readonly durationMs: number;
      }
    | undefined;
}
