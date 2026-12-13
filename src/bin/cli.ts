#!/usr/bin/env node
import { existsSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Context } from "cordis";
import { Cli, CliSyntaxError, Input } from "@cordisjs/cli";
import { LionReportError } from "../core/index.ts";
import type { Diagnostic, ExitCode } from "../core/index.ts";
import {
  ReportService,
  formatCliFailureText,
  formatCliJsonEnvelope,
  registerReportCommands,
  registerSlidesCommands,
} from "../cordis/index.ts";
import type { CliIo } from "../cordis/index.ts";

function inferCommandName(argv: readonly string[]): string {
  return argv.find((token) => !token.startsWith("-")) ?? "cli";
}

function ensureTrailingNewline(text: string): string {
  return text.endsWith("\n") ? text : `${text}\n`;
}

export async function runCli(argv: readonly string[], io: CliIo = {}): Promise<ExitCode> {
  const startedAt = Date.now();
  const writeStdout = io.stdout ?? ((chunk: string) => process.stdout.write(chunk));
  const writeStderr = io.stderr ?? ((chunk: string) => process.stderr.write(chunk));
  const jsonMode = argv.includes("--json");
  const verbose = argv.includes("-v") || argv.includes("--verbose");
  const fallbackCommand = inferCommandName(argv);

  try {
    const ctx = new Context();
    try {
      const cli = new Cli(ctx, { name: "lion-report" });
      const report = new ReportService(ctx);
      registerReportCommands(cli, report, io);
      registerSlidesCommands(cli, io);
      const output = await cli.execute(new Input.Argv([...argv]));
      if (typeof output === "string" && output.length > 0) {
        writeStdout(ensureTrailingNewline(output));
      }
      return 0;
    } finally {
      await ctx.fiber.dispose();
    }
  } catch (error) {
    let exitCode: ExitCode;
    let code: string;
    let message: string;
    let command = fallbackCommand;
    let diagnostics: readonly Diagnostic[] = [];
    let hint: string | undefined;

    if (error instanceof CliSyntaxError) {
      exitCode = 2;
      code = "cli-syntax-error";
      message = error.message;
      command = error.command !== "" ? error.command : fallbackCommand;
      diagnostics = [{ severity: "error", code, message }];
      hint = "Run `lion-report --help` or `<command> --help` for usage.";
    } else if (error instanceof LionReportError) {
      exitCode = error.exitCode;
      code = error.code;
      message = error.message;
      diagnostics =
        error.diagnostics.length > 0 ? error.diagnostics : [{ severity: "error", code, message }];
      hint = error.hint;
    } else {
      exitCode = 3;
      code = "unexpected-error";
      message = error instanceof Error ? error.message : String(error);
      diagnostics = [{ severity: "error", code, message }];
    }

    if (jsonMode) {
      writeStdout(
        ensureTrailingNewline(
          formatCliJsonEnvelope({
            ok: false,
            command,
            exitCode,
            summary: message,
            diagnostics,
            durationMs: Date.now() - startedAt,
          }),
        ),
      );
    } else {
      writeStderr(
        ensureTrailingNewline(formatCliFailureText({ code, message, diagnostics, hint, verbose })),
      );
    }
    return exitCode;
  }
}

function isMainModule(): boolean {
  const entry = process.argv[1];
  if (entry === undefined || !existsSync(entry)) return false;
  return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
}

if (isMainModule()) {
  process.exitCode = await runCli(process.argv.slice(2));
}
