import { z } from "zod";
import type { ReportConfig } from "../types.ts";

const DefaultsSchema = z
  .object({
    lang: z.enum(["zh", "en"]).default("zh"),
    template: z.string().min(1).default("brief"),
    theme: z.string().min(1).default("editorial"),
    toc: z.boolean().optional(),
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

/** .strict() policy schema (S-02); a `0` image limit disables the respective ceiling. */
export const ReportConfigSchema = z
  .object({
    defaults: DefaultsSchema.prefault({}),
    limits: LimitsSchema.prefault({}),
    themeToggle: z.boolean().default(true),
    print: PrintSchema.prefault({}),
  })
  .strict();

/** One config tier (file layer or CLI overrides); absent keys fall through to the lower tier. */
export const ReportConfigLayerSchema = z
  .object({
    defaults: DefaultsSchema.partial().optional(),
    limits: LimitsSchema.partial().optional(),
    themeToggle: z.boolean().optional(),
    print: PrintSchema.partial().optional(),
  })
  .strict();

export type ReportConfigOverrides = z.infer<typeof ReportConfigLayerSchema>;

export const DEFAULT_REPORT_CONFIG: ReportConfig = {
  defaults: { lang: "zh", template: "brief", theme: "editorial" },
  limits: { maxImageBytes: 2_097_152, maxTotalImageBytes: 10_485_760 },
  themeToggle: true,
  print: { bilingualMode: "active", expandDetails: true, forceLight: true },
};
