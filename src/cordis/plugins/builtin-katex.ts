import type { Component, Context } from "cordis";
import { z } from "zod";
import { createKatexMathRenderer, createKatexSyntaxExtension } from "../../core/plugins/katex.ts";

export const BuiltinKatexConfigSchema = z
  .object({
    output: z.enum(["htmlAndMathml", "mathml"]).default("htmlAndMathml"),
  })
  .strict()
  .default({ output: "htmlAndMathml" });

export type BuiltinKatexPluginConfig = z.infer<typeof BuiltinKatexConfigSchema>;

export const builtinKatexPlugin: Component.Object<BuiltinKatexPluginConfig> = {
  name: "lion-report:builtin-katex",
  inject: ["report"],
  Config: BuiltinKatexConfigSchema,
  apply(ctx: Context, config: BuiltinKatexPluginConfig): void {
    ctx.report.registerSyntaxExtension(createKatexSyntaxExtension());
    ctx.report.registerMathRenderer(createKatexMathRenderer({ output: config.output }));
  },
};
