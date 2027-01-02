import type { z } from "zod";
import type { AssetOwnershipState } from "./assets/lock-state.ts";
import type { L1BehaviorName } from "./behaviors/generated-bundles.ts";

/**
 * Process exit tiers (S-03): 0 success, 1 domain validation / gate failure,
 * 2 CLI usage / invalid config / missing input / engine mismatch, 3 unexpected runtime failure.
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

/** Canonical slot contract of a primitive (`S-01` & `manifest 0.1`). */
export type SlotRule = "none" | "markdown" | "gfm-table" | "inline-text";

/**
 * L4 primitive registered in the active `ReportCatalog` (`S-01`); pure Vanilla, zero `cordis` imports.
 * Props are validated uniformly against Draft 2020-12 `jsonSchema` via `Ajv2020` (derived automatically
 * when programmatic callers pass `propsSchema`).
 */
export interface PrimitiveDefinition {
  readonly name: string;
  readonly id?: string | undefined;
  readonly kind: PrimitiveKind;
  readonly description: string;
  /** JSON Schema Draft 2020-12 object validating JSX literal props. */
  readonly jsonSchema?: Readonly<Record<string, unknown>> | undefined;
  /** Optional Zod schema for programmatic registration; converted to `jsonSchema` by `defineReportPrimitive`. */
  readonly propsSchema?: z.ZodType | undefined;
  readonly slots: SlotRule;
  /** Renderer-agnostic L1 token dot-paths consumed by this primitive (`colors.*`, `spacing.*`, ...). */
  readonly tokens: readonly string[];
  readonly behaviors?: readonly L1BehaviorName[] | undefined;
  readonly templateLiquid?: string | undefined;
  readonly styleCss?: string | undefined;
  readonly hostTag?: string | undefined;
  readonly example?: string | undefined;
}

export interface ReportCatalog {
  readonly primitives: ReadonlyMap<string, PrimitiveDefinition>;
  list(): readonly PrimitiveDefinition[];
  get(name: string): PrimitiveDefinition | undefined;
  has(name: string): boolean;
}

/** Canonicalized BCP-47 language tag (e.g. `"en"`, `"zh"`, `"zh-CN"`, `"ja"`). */
export type ReportLang = string;

export type BilingualPrintMode = "active" | "both";

export type KatexFeatureMode = "htmlAndMathml" | "mathml" | false;

export type PluginConfigEntry = string | readonly [string, Readonly<Record<string, unknown>>];

export type RegistryConfigEntry =
  | string
  | {
      readonly url: string;
      readonly headers?: Readonly<Record<string, string>> | undefined;
    };

/**
 * Hermetic 3-level policy layer (`S-02` / `D-05` Verdict 5):
 * `CLI flags > Frontmatter > project .lion-report/config.json (implicit root:true) > built-in defaults`.
 */
export interface ReportConfig {
  readonly schemaVersion?: "0.1" | undefined;
  readonly root?: boolean | undefined;
  readonly engines?:
    | {
        readonly lionReport?: string | undefined;
      }
    | undefined;
  readonly defaults: {
    readonly lang: ReportLang;
    readonly template: string;
    readonly theme: string;
    readonly toc?: boolean | undefined;
  };
  readonly features: {
    readonly shiki: boolean;
    readonly katex: KatexFeatureMode;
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
  readonly plugins: readonly PluginConfigEntry[];
  readonly registries?: Readonly<Record<string, RegistryConfigEntry>> | undefined;
  /** True when a project/explicit config file explicitly provided `defaults.theme`. */
  readonly explicitThemeConfigured?: boolean | undefined;
}

/** Report frontmatter (`S-02`); only `title` is required. */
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

/** Hermetic 4-level `AssetResolver` precedence (`D-05` Verdict 5): 1 CLI > 2 project > 3 plugin > 4 built-in. */
export type AssetTier = 1 | 2 | 3 | 4;

export interface AssetEngines {
  readonly lionReport: string;
  readonly tokenContract: "0.1";
}

export interface DerivedFromRef {
  readonly id: string;
  readonly version: string;
  readonly source?: string | undefined;
}

export interface AssetManifestCommon {
  readonly schemaVersion: "0.1";
  readonly id: string;
  readonly version: string;
  readonly description: string;
  readonly license: string;
  readonly author: string;
  readonly engines: AssetEngines;
  readonly derivedFrom?: DerivedFromRef | undefined;
}

/** `manifest.json` (`schemaVersion: "0.1"`) for pure-data `DESIGN.md` themes. */
export interface ThemeManifest extends AssetManifestCommon {
  readonly kind: "theme";
}

/** `manifest.json` (`schemaVersion: "0.1"`) for Liquid page layout templates. */
export interface TemplateManifest extends AssetManifestCommon {
  readonly kind: "template";
  readonly defaultToc: boolean;
  readonly defaultTheme?: string | undefined;
  readonly requires?:
    | {
        readonly components?: readonly string[] | undefined;
      }
    | undefined;
  readonly behaviors?: readonly L1BehaviorName[] | undefined;
}

/** `manifest.json` (`schemaVersion: "0.1"`) for Light DOM `<lr-*>` Liquid components. */
export interface ComponentManifest extends AssetManifestCommon {
  readonly kind: "component";
  readonly tagName: string;
  readonly componentKind: PrimitiveKind;
  readonly slots: SlotRule;
  readonly tokens: readonly string[];
  readonly behaviors?: readonly L1BehaviorName[] | undefined;
  readonly override?: boolean | undefined;
}

export type AssetManifest = ThemeManifest | TemplateManifest | ComponentManifest;

export interface ResolvedAsset<T extends AssetManifest = AssetManifest> {
  readonly manifest: T;
  readonly id: string;
  readonly shortName: string;
  readonly tier: AssetTier;
  readonly dirPath: string;
  readonly files: readonly string[];
  readonly ownershipState: AssetOwnershipState;
  readonly integrity: string;
  /** Populated only when Tier-1 `--theme` points directly at a standalone `DESIGN.md` file. */
  readonly directDesignMdPath?: string | undefined;
}

/** Single-File Guard verdict (`S-03`): `ok: true` means the artifact is a pure offline single file. */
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
