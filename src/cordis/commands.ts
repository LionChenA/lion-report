import { resolve } from "node:path";
import { CliSyntaxError } from "@cordisjs/cli";
import type { Cli } from "@cordisjs/cli";
import type { CordisPluginHost } from "./plugin-host.ts";
import { runBuildCommand, runCheckCommand, runDevCommand } from "./report-handlers.ts";
import type { CliIo } from "./report-handlers.ts";
import type { ReportService } from "./service.ts";
import {
  runAddCommand,
  runAssetsCommand,
  runAssetsEjectCommand,
  runCatalogCommand,
  runCleanCommand,
  runInitCommand,
  runRemoveCommand,
  runUpdateCommand,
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
    .command(
      "add <...refs>",
      "Install pure-data themes, components, or templates into .lion-report/",
    )
    .option("--config [path]", "Explicit config.json path", { type: nonEmpty("--config") })
    .option("--ui-lang [lang]", "CLI diagnostic UI language (BCP-47 tag)", {
      type: nonEmpty("--ui-lang"),
    })
    .option("--ignore-engines", "Downgrade SemVer engine mismatches to warnings")
    .option("--force", "Overwrite locally customized assets")
    .option("--json", "Emit JSON envelope")
    .action(({ options }, ...refs) =>
      runAddCommand({
        refs: refs.filter((r): r is string => typeof r === "string" && r.length > 0),
        config: options.config,
        ignoreEngines: options.ignoreEngines,
        force: options.force,
        json: options.json,
        cwd,
        report,
        host,
      }),
    );

  cli
    .command("update [...assetIds]", "Update locked assets from .lion-report/lock.json")
    .option("--all", "Update all locked assets")
    .option("--config [path]", "Explicit config.json path", { type: nonEmpty("--config") })
    .option("--ui-lang [lang]", "CLI diagnostic UI language (BCP-47 tag)", {
      type: nonEmpty("--ui-lang"),
    })
    .option("--ignore-engines", "Downgrade SemVer engine mismatches to warnings")
    .option("--force", "Overwrite locally customized assets")
    .option("--json", "Emit JSON envelope")
    .action(({ options }, ...assetIds) =>
      runUpdateCommand({
        assetIds: assetIds.filter((id): id is string => typeof id === "string" && id.length > 0),
        all: options.all,
        config: options.config,
        ignoreEngines: options.ignoreEngines,
        force: options.force,
        json: options.json,
        cwd,
        report,
        host,
      }),
    );

  cli
    .command("remove <assetId>", "Remove an installed project asset from .lion-report/")
    .option("--config [path]", "Explicit config.json path", { type: nonEmpty("--config") })
    .option("--ui-lang [lang]", "CLI diagnostic UI language (BCP-47 tag)", {
      type: nonEmpty("--ui-lang"),
    })
    .option("--force", "Remove even if installed templates depend on this component")
    .option("--json", "Emit JSON envelope")
    .action(({ options }, assetId) =>
      runRemoveCommand({
        assetId,
        config: options.config,
        force: options.force,
        json: options.json,
        cwd,
        report,
        host,
      }),
    );

  cli
    .command(
      "assets [kindOrAction] [target]",
      "List resolved assets across 4 tiers or eject an asset",
    )
    .option("--config [path]", "Explicit config.json path", { type: nonEmpty("--config") })
    .option("--ui-lang [lang]", "CLI diagnostic UI language (BCP-47 tag)", {
      type: nonEmpty("--ui-lang"),
    })
    .option("--ignore-engines", "Downgrade SemVer engine mismatches to warnings")
    .option("--json", "Emit JSON envelope")
    .action(({ options }, kindOrAction, target) => {
      if (kindOrAction === "eject") {
        return runAssetsEjectCommand({
          assetId: target,
          config: options.config,
          ignoreEngines: options.ignoreEngines,
          json: options.json,
          cwd,
          report,
          host,
        });
      }
      return runAssetsCommand({
        kind: kindOrAction,
        json: options.json,
        config: options.config,
        ignoreEngines: options.ignoreEngines,
        cwd,
        report,
        host,
      });
    });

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
