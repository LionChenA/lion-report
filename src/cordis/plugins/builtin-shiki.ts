import type { Component, Context } from "cordis";
import { z } from "zod";
import { createShikiCodeBlockRenderer } from "../../core/plugins/shiki.ts";

export const BuiltinShikiConfigSchema = z.object({}).strict().default({});

export type BuiltinShikiPluginConfig = z.infer<typeof BuiltinShikiConfigSchema>;

export const builtinShikiPlugin: Component.Object<BuiltinShikiPluginConfig> = {
  name: "lion-report:builtin-shiki",
  inject: ["report"],
  Config: BuiltinShikiConfigSchema,
  apply(ctx: Context): void {
    ctx.report.registerCodeBlockRenderer(createShikiCodeBlockRenderer());
  },
};
