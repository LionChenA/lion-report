import type { Component, Context } from "cordis";
import { z } from "zod";
import { createViteWorkbenchEnhancer } from "../../vite/workbench.ts";

export const DevWorkbenchConfigSchema = z.object({}).strict().default({});

export type DevWorkbenchPluginConfig = z.infer<typeof DevWorkbenchConfigSchema>;

export const devWorkbenchPlugin: Component.Object<DevWorkbenchPluginConfig> = {
  name: "lion-report:dev-workbench",
  inject: ["report"],
  Config: DevWorkbenchConfigSchema,
  apply(ctx: Context): void {
    ctx.report.registerDevServerEnhancer(createViteWorkbenchEnhancer());
  },
};
