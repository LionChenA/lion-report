import type { Cli } from "@cordisjs/cli";
import type { Component, Context } from "cordis";
import { registerReportCommands } from "../commands.ts";
import type { CliIo } from "../commands.ts";
import type { CordisPluginHost } from "../plugin-host.ts";

export interface CliCommandsPluginConfig {
  readonly cli: Cli;
  readonly host?: CordisPluginHost | undefined;
  readonly io?: CliIo | undefined;
}

export const cliCommandsPlugin: Component.Object<CliCommandsPluginConfig> = {
  name: "lion-report:cli-commands",
  inject: ["report"],
  apply(ctx: Context, config: CliCommandsPluginConfig): void {
    registerReportCommands(config.cli, ctx.report, config.io, config.host);
  },
};
