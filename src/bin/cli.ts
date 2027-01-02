#!/usr/bin/env node
import { existsSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Cli, CliSyntaxError, Input } from "@cordisjs/cli";
import { Context } from "cordis";
import {
  CordisPluginHost,
  ReportService,
  cliCommandsPlugin,
  formatCliFailureText,
  formatCliJsonEnvelope,
} from "../cordis/index.ts";
import type { CliIo } from "../cordis/index.ts";
import { loadUserCliPrefs } from "../core/config/index.ts";
import { resolveUiLang } from "../core/i18n/index.ts";
import { LionReportError } from "../core/index.ts";
import type { Diagnostic, ExitCode } from "../core/index.ts";

function inferCommandName(argv: readonly string[]): string {
  return argv.find((token) => !token.startsWith("-")) ?? "cli";
}

function extractRawUiLangArg(argv: readonly string[]): string | undefined {
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--") break;
    if (token === "--ui-lang") {
      const next = argv[i + 1];
      return next !== undefined && !next.startsWith("-") ? next : undefined;
    }
    if (token !== undefined && token.startsWith("--ui-lang=")) {
      return token.slice("--ui-lang=".length);
    }
  }
  return undefined;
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
  const cwd = resolve(io.cwd ?? process.cwd());
  let uiLang = "en";

  try {
    const userPrefs = await loadUserCliPrefs(io.userConfigDir);
    uiLang = resolveUiLang({
      cliUiLang: extractRawUiLangArg(argv),
      envUiLang: process.env["LION_REPORT_LANG"],
      userPrefUiLang: userPrefs.uiLang,
    });

    const ctx = new Context();
    try {
      const cli = new Cli(ctx, { name: "lion-report" });
      const report = new ReportService(ctx);
      const host = new CordisPluginHost({
        projectRoot: cwd,
        ctx,
        report,
      });
      await ctx.use(cliCommandsPlugin, { cli, host, io });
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
        ensureTrailingNewline(
          formatCliFailureText({ code, message, diagnostics, hint, verbose, uiLang }),
        ),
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
