import type { Component, Context } from "cordis";
import { z } from "zod";
import { collectBuiltinAssetContributions } from "../../core/plugins/builtin-assets.ts";

export const BuiltinAssetsConfigSchema = z
  .object({
    builtinAssetsDir: z.string().min(1).optional(),
  })
  .strict()
  .default({});

export type BuiltinAssetsPluginConfig = z.infer<typeof BuiltinAssetsConfigSchema>;

export const builtinAssetsPlugin: Component.Object<BuiltinAssetsPluginConfig> = {
  name: "lion-report:builtin-assets",
  inject: ["report"],
  Config: BuiltinAssetsConfigSchema,
  apply(ctx: Context, config: BuiltinAssetsPluginConfig): void {
    const packs = collectBuiltinAssetContributions(config.builtinAssetsDir);
    ctx.report.registerAssetPacks(packs);
  },
};
