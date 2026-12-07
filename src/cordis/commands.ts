import { resolve } from "node:path";
import { CliSyntaxError } from "@cordisjs/cli";
import type { Cli } from "@cordisjs/cli";
import { runBuildCommand, runCheckCommand, runDevCommand } from "./report-handlers.ts";
import type { CliIo } from "./report-handlers.ts";
import {
  runAssetsCommand,
  runCatalogCommand,
  runCleanCommand,
  runInitCommand,
} from "./workspace-handlers.ts";
import type { ReportService } from "./service.ts";

export type { CliIo };

function nonEmpty(flag: string): (value: string) => string {
  return (value: string) => {
    if (typeof value !== "string" || value.length === 0) {
      throw new CliSyntaxError(`missing value for ${flag}`);
    }
    return value;
  };
}

export function registerReportCommands(cli: Cli, report: ReportService, io: CliIo = {}): void {
  const cwd = resolve(io.cwd ?? process.cwd());

  cli
    .command("build <entry>", "Compile one Markdown/MDX report to single-file HTML")
    .option("--alt [file]", "Secondary language report file", { type: nonEmpty("--alt") })
    .option("-o, --output [path]", "Output HTML path", { type: nonEmpty("-o, --output") })
    .option("--theme [theme]", "Theme name or path", { type: nonEmpty("--theme") })
    .option("--template [template]", "Template name", { type: nonEmpty("--template") })
    .option("--lang [lang]", "Primary language (zh | en)", { type: nonEmpty("--lang") })
    .option("--toc", "Force enable table of contents")
    .option("--no-toc", "Force disable table of contents")
    .option("--config [path]", "Explicit config.json path", { type: nonEmpty("--config") })
    .option("--keep-failed [path]", "Save rejected HTML on guard failure", {
      type: nonEmpty("--keep-failed"),
    })
    .option("--json", "Emit JSON envelope")
    .option("-v, --verbose", "Show full error output")
    .action(({ options }, entry) => runBuildCommand({ entry, options, cwd, report }));

  cli
    .command("check <entry>", "Run non-Astro preflight checks without building HTML")
    .option("--alt [file]", "Secondary language report file", { type: nonEmpty("--alt") })
    .option("--theme [theme]", "Theme name or path", { type: nonEmpty("--theme") })
    .option("--template [template]", "Template name", { type: nonEmpty("--template") })
    .option("--config [path]", "Explicit config.json path", { type: nonEmpty("--config") })
    .option("--json", "Emit JSON envelope")
    .option("-v, --verbose", "Show full error output")
    .action(({ options }, entry) => runCheckCommand({ entry, options, cwd, report }));

  cli
    .command("catalog", "Print derived L4 primitive prompt cards or JSON Schema")
    .option("--prompt", "Emit Markdown prompt card (default)")
    .option("--json-schema", "Emit Draft 2020-12 JSON Schema")
    .option("--primitive [name]", "Filter to a single primitive", {
      type: nonEmpty("--primitive"),
    })
    .action(({ options }) => runCatalogCommand({ ...options, report }));

  cli
    .command("dev [entry]", "Start live preview server and /__playground shell")
    .option("--alt [file]", "Secondary language report file", { type: nonEmpty("--alt") })
    .option("--port [port]", "HTTP listen port", { type: nonEmpty("--port") })
    .option("--theme [theme]", "Theme name or path", { type: nonEmpty("--theme") })
    .option("--template [template]", "Template name", { type: nonEmpty("--template") })
    .option("--open", "Open preview URL in default browser")
    .option("--no-playground", "Disable /__playground shell")
    .action(({ options }, entry) => runDevCommand({ entry, options, cwd, report, io }));

  cli
    .command("init [dir]", "Scaffold sample report.mdx and .lion-report/config.json")
    .option("--template [template]", "Initial template (brief | research)", {
      type: nonEmpty("--template"),
    })
    .option("--lang [lang]", "Initial language (zh | en)", { type: nonEmpty("--lang") })
    .option("--force", "Overwrite existing scaffold files")
    .option("--json", "Emit JSON envelope")
    .action(({ options }, dir) => runInitCommand({ dir, options, cwd }));

  cli
    .command("assets [kind]", "List resolved assets across 5 tiers")
    .option("--json", "Emit JSON envelope")
    .action(({ options }, kind) => runAssetsCommand({ kind, json: options.json, cwd, report }));

  cli
    .command("themes", "Alias for `assets themes`")
    .option("--json", "Emit JSON envelope")
    .action(({ options }) => runAssetsCommand({ kind: "themes", json: options.json, cwd, report }));

  cli
    .command("clean", "Remove leftover lion-report-job-* temporary directories")
    .option("--cache", "Also remove lion-report-cache-* directories")
    .option("--json", "Emit JSON envelope")
    .action(({ options }) => runCleanCommand({ cache: options.cache, json: options.json }));
}
