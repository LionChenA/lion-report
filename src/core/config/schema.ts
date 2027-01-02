import { z } from "zod";
import { canonicalizeBcp47, DEFAULT_REPORT_LANG } from "../i18n/index.ts";
import type { ReportConfig } from "../types.ts";

/**
 * Matches either a full scoped ID (`@scope/kebab-name`) or a bare short slug (`kebab-name`).
 * Shared across `Frontmatter`, `ReportConfig.defaults`, `TemplateManifest.defaultTheme`, and CLI flags.
 */
export const ASSET_REF_RE = /^(?:@[a-z0-9-]+\/)?[a-z][a-z0-9-]*$/;

export const AssetRefSchema = z.string().regex(ASSET_REF_RE, {
  message: 'must be "@scope/kebab-name" or bare "kebab-name"',
});

/** Theme reference accepts `@scope/kebab-name`, bare `kebab-name`, or a relative/explicit path (`./DESIGN.md`). */
export const ThemeRefSchema = z
  .string()
  .min(1)
  .refine((val) => ASSET_REF_RE.test(val) || /[\\/]/.test(val) || val.endsWith(".md"), {
    message: 'must be "@scope/kebab-name", bare "kebab-name", or a DESIGN.md / directory path',
  });

export const Bcp47LangSchema = z
  .string()
  .min(1)
  .transform((val, ctx) => {
    try {
      return canonicalizeBcp47(val);
    } catch {
      ctx.addIssue({
        code: "custom",
        message: `Invalid BCP-47 language tag "${val}"`,
      });
      return z.NEVER;
    }
  });

const DefaultsSchema = z
  .object({
    lang: Bcp47LangSchema.default(DEFAULT_REPORT_LANG),
    template: AssetRefSchema.default("brief"),
    theme: ThemeRefSchema.default("editorial"),
    toc: z.boolean().optional(),
  })
  .strict();

const FeaturesSchema = z
  .object({
    shiki: z.boolean().default(true),
    katex: z
      .union([z.literal("htmlAndMathml"), z.literal("mathml"), z.literal(false)])
      .default("htmlAndMathml"),
  })
  .strict();

const LimitsSchema = z
  .object({
    maxImageBytes: z.number().int().min(0).default(2_097_152),
    maxTotalImageBytes: z.number().int().min(0).default(10_485_760),
  })
  .strict();

const PrintSchema = z
  .object({
    bilingualMode: z.enum(["active", "both"]).default("active"),
    expandDetails: z.boolean().default(true),
    forceLight: z.boolean().default(true),
  })
  .strict();

const PluginEntrySchema = z.union([
  z.string().min(1),
  z.tuple([z.string().min(1), z.record(z.string(), z.unknown())]),
]);

const RegistryEntrySchema = z.union([
  z.string().min(1),
  z
    .object({
      url: z.string().min(1),
      headers: z.record(z.string().min(1), z.string()).optional(),
    })
    .strict(),
]);

const EnginesSchema = z
  .object({
    lionReport: z.string().min(1).optional(),
  })
  .strict();

/** `.strict()` hermetic project policy schema (`S-02` / `D-05` Verdict 5). */
export const ReportConfigSchema = z
  .object({
    schemaVersion: z.literal("0.1").optional(),
    root: z.boolean().optional(),
    engines: EnginesSchema.optional(),
    defaults: DefaultsSchema.prefault({}),
    features: FeaturesSchema.prefault({}),
    limits: LimitsSchema.prefault({}),
    themeToggle: z.boolean().default(true),
    print: PrintSchema.prefault({}),
    plugins: z.array(PluginEntrySchema).default([]),
    registries: z.record(z.string().regex(/^@[a-z0-9-]+$/), RegistryEntrySchema).optional(),
  })
  .strict();

/** One config tier (project `.lion-report/config.json` layer or CLI overrides). */
export const ReportConfigLayerSchema = z
  .object({
    schemaVersion: z.literal("0.1").optional(),
    root: z.boolean().optional(),
    engines: EnginesSchema.optional(),
    defaults: DefaultsSchema.partial().optional(),
    features: FeaturesSchema.partial().optional(),
    limits: LimitsSchema.partial().optional(),
    themeToggle: z.boolean().optional(),
    print: PrintSchema.partial().optional(),
    plugins: z.array(PluginEntrySchema).optional(),
    registries: z.record(z.string().regex(/^@[a-z0-9-]+$/), RegistryEntrySchema).optional(),
  })
  .strict();

export type ReportConfigOverrides = z.infer<typeof ReportConfigLayerSchema>;

/**
 * Strict schema for `~/.config/lion-report/config.json`: permits ONLY non-output CLI/dev preferences
 * and `init` scaffold seeds (`D-05` Verdict 5 — never merged into `buildReport` / `checkReport`).
 */
export const UserCliPrefsSchema = z
  .object({
    uiLang: Bcp47LangSchema.optional(),
    dev: z
      .object({
        open: z.boolean().optional(),
        port: z.number().int().min(0).max(65_535).optional(),
      })
      .strict()
      .optional(),
    init: z
      .object({
        lang: Bcp47LangSchema.optional(),
        template: AssetRefSchema.optional(),
        theme: ThemeRefSchema.optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export type UserCliPrefs = z.infer<typeof UserCliPrefsSchema>;

export const DEFAULT_REPORT_CONFIG: ReportConfig = {
  defaults: { lang: DEFAULT_REPORT_LANG, template: "brief", theme: "editorial" },
  features: { shiki: true, katex: "htmlAndMathml" },
  limits: { maxImageBytes: 2_097_152, maxTotalImageBytes: 10_485_760 },
  themeToggle: true,
  print: { bilingualMode: "active", expandDetails: true, forceLight: true },
  plugins: [],
};
