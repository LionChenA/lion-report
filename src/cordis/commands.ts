import { resolve } from "node:path";
import { CliSyntaxError } from "@cordisjs/cli";
import type { Cli } from "@cordisjs/cli";
import type { CordisPluginHost } from "./plugin-host.ts";
import { runBuildCommand, runCheckCommand, runDevCommand } from "./report-handlers.ts";
import type { CliIo } from "./report-handlers.ts";
import type { ReportService } from "./service.ts";
import {
  runAssetsCommand,
  runCatalogCommand,
  runCleanCommand,
  runInitCommand,
} from "./workspace-handlers.ts";

export type { CliIo };

function nonEmpty(flag: string): (value: string) => string {
  return (value: string) => {
    if (typeof value !== "string" || value.length === 0) {
      throw new CliSyntaxError(`missing value for ${flag}`);
    }
    return value;
  };
}

export function registerReportCommands(
  cli: Cli,
  report: ReportService,
  io: CliIo = {},
  host?: CordisPluginHost,
): void {
  const cwd = resolve(io.cwd ?? process.cwd());

  cli
    .command("build <entry>", "Compile one Markdown/MDX report to single-file HTML")
    .option("--alt [file]", "Secondary language report file", { type: nonEmpty("--alt") })
    .option("-o, --output [path]", "Output HTML path", { type: nonEmpty("-o, --output") })
    .option("--theme [theme]", "Theme name or path", { type: nonEmpty("--theme") })
    .option("--template [template]", "Template name", { type: nonEmpty("--template") })
    .option("--lang [lang]", "Primary language (BCP-47 tag)", { type: nonEmpty("--lang") })
    .option("--ui-lang [lang]", "CLI diagnostic UI language (BCP-47 tag)", {
      type: nonEmpty("--ui-lang"),
    })
    .option("--ignore-engines", "Downgrade SemVer engine mismatches to warnings")
    .option("--toc", "Force enable table of contents")
    .option("--no-toc", "Force disable table of contents")
    .option("--config [path]", "Explicit config.json path", { type: nonEmpty("--config") })
    .option("--keep-failed [path]", "Save rejected HTML on guard failure", {
      type: nonEmpty("--keep-failed"),
    })
    .option("--json", "Emit JSON envelope")
    .option("-v, --verbose", "Show full error output")
    .action(({ options }, entry) => runBuildCommand({ entry, options, cwd, report, host }));

  cli
    .command("check <entry>", "Run preflight checks without building HTML")
    .option("--alt [file]", "Secondary language report file", { type: nonEmpty("--alt") })
    .option("--theme [theme]", "Theme name or path", { type: nonEmpty("--theme") })
    .option("--template [template]", "Template name", { type: nonEmpty("--template") })
    .option("--lang [lang]", "Primary language (BCP-47 tag)", { type: nonEmpty("--lang") })
    .option("--ui-lang [lang]", "CLI diagnostic UI language (BCP-47 tag)", {
      type: nonEmpty("--ui-lang"),
    })
    .option("--ignore-engines", "Downgrade SemVer engine mismatches to warnings")
    .option("--config [path]", "Explicit config.json path", { type: nonEmpty("--config") })
    .option("--json", "Emit JSON envelope")
    .option("-v, --verbose", "Show full error output")
    .action(({ options }, entry) => runCheckCommand({ entry, options, cwd, report, host }));

  cli
    .command("catalog", "Print derived L4 primitive prompt cards or JSON Schema")
    .option("--prompt", "Emit Markdown prompt card (default)")
    .option("--json-schema", "Emit Draft 2020-12 JSON Schema")
    .option("--primitive [name]", "Filter to a single primitive", {
      type: nonEmpty("--primitive"),
    })
    .option("--config [path]", "Explicit config.json path", { type: nonEmpty("--config") })
    .option("--ui-lang [lang]", "CLI diagnostic UI language (BCP-47 tag)", {
      type: nonEmpty("--ui-lang"),
    })
    .option("--ignore-engines", "Downgrade SemVer engine mismatches to warnings")
    .action(({ options }) => runCatalogCommand({ ...options, cwd, report, host }));

  cli
    .command("dev [entry]", "Start Vite 8 HMR preview server and Dev Workbench")
    .option("--alt [file]", "Secondary language report file", { type: nonEmpty("--alt") })
    .option("--port [port]", "HTTP listen port", { type: nonEmpty("--port") })
    .option("--theme [theme]", "Theme name or path", { type: nonEmpty("--theme") })
    .option("--template [template]", "Template name", { type: nonEmpty("--template") })
    .option("--lang [lang]", "Primary language (BCP-47 tag)", { type: nonEmpty("--lang") })
    .option("--ui-lang [lang]", "Workbench & CLI UI language (BCP-47 tag)", {
      type: nonEmpty("--ui-lang"),
    })
    .option("--ignore-engines", "Downgrade SemVer engine mismatches to warnings")
    .option("--config [path]", "Explicit config.json path", { type: nonEmpty("--config") })
    .option("--open", "Open preview URL in default browser")
    .option("--no-playground", "Disable Dev Workbench overlay")
    .action(({ options }, entry) => runDevCommand({ entry, options, cwd, report, io, host }));

  cli
    .command("init [dir]", "Scaffold sample report.mdx and .lion-report/config.json")
    .option("--template [template]", "Initial template (brief | research)", {
      type: nonEmpty("--template"),
    })
    .option("--lang [lang]", "Initial language (BCP-47 tag)", { type: nonEmpty("--lang") })
    .option("--ui-lang [lang]", "CLI diagnostic UI language (BCP-47 tag)", {
      type: nonEmpty("--ui-lang"),
    })
    .option("--force", "Overwrite existing scaffold files")
    .option("--json", "Emit JSON envelope")
    .action(({ options }, dir) =>
      runInitCommand({ dir, options, cwd, userConfigDir: io.userConfigDir }),
    );

  cli
    .command("assets [kind]", "List resolved assets across 4 tiers")
    .option("--config [path]", "Explicit config.json path", { type: nonEmpty("--config") })
    .option("--ui-lang [lang]", "CLI diagnostic UI language (BCP-47 tag)", {
      type: nonEmpty("--ui-lang"),
    })
    .option("--ignore-engines", "Downgrade SemVer engine mismatches to warnings")
    .option("--json", "Emit JSON envelope")
    .action(({ options }, kind) =>
      runAssetsCommand({
        kind,
        json: options.json,
        config: options.config,
        ignoreEngines: options.ignoreEngines,
        cwd,
        report,
        host,
      }),
    );

  cli
    .command("themes", "Alias for `assets themes`")
    .option("--config [path]", "Explicit config.json path", { type: nonEmpty("--config") })
    .option("--ui-lang [lang]", "CLI diagnostic UI language (BCP-47 tag)", {
      type: nonEmpty("--ui-lang"),
    })
    .option("--ignore-engines", "Downgrade SemVer engine mismatches to warnings")
    .option("--json", "Emit JSON envelope")
    .action(({ options }) =>
      runAssetsCommand({
        kind: "themes",
        json: options.json,
        config: options.config,
        ignoreEngines: options.ignoreEngines,
        cwd,
        report,
        host,
      }),
    );

  cli
    .command("clean", "Remove leftover lion-report-job-* temporary directories")
    .option("--cache", "Also remove lion-report-cache-* directories")
    .option("--ui-lang [lang]", "CLI diagnostic UI language (BCP-47 tag)", {
      type: nonEmpty("--ui-lang"),
    })
    .option("--json", "Emit JSON envelope")
    .action(({ options }) => runCleanCommand({ cache: options.cache, json: options.json }));
}
