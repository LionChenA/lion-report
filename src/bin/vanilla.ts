#!/usr/bin/env node
import { existsSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  LionReportError,
  buildReport,
  checkReport,
  createBuiltinCatalog,
  exportCatalogJsonSchema,
  formatCatalogPrompt,
} from "../core/index.ts";
import type { CliJsonEnvelope, Diagnostic, ExitCode } from "../core/index.ts";

export interface VanillaCliIo {
  readonly stdout?: ((chunk: string) => void) | undefined;
  readonly stderr?: ((chunk: string) => void) | undefined;
  readonly cwd?: string | undefined;
}

const S = { type: "string" } as const;
const B = { type: "boolean" } as const;
const OPTS = {
  alt: S,
  output: { ...S, short: "o" },
  theme: S,
  template: S,
  lang: S,
  toc: B,
  "no-toc": B,
  config: S,
  "keep-failed": S,
  json: B,
  verbose: { ...B, short: "v" },
  prompt: B,
  "json-schema": B,
  primitive: S,
} as const;

function failUsage(message: string): never {
  throw new LionReportError({ code: "cli-syntax-error", exitCode: 2, message });
}

function capUtf8(text: string): string {
  if (Buffer.byteLength(text, "utf8") <= 2048) return text;
  const suffix = "\n... (+1 more, pass -v for full output)";
  let bytes = 0;
  let out = "";
  for (const ch of text) {
    const w = Buffer.byteLength(ch, "utf8");
    if (bytes + w > 2048 - Buffer.byteLength(suffix, "utf8")) break;
    out += ch;
    bytes += w;
  }
  return `${out}${suffix}`;
}

export async function runVanillaCli(
  argv: readonly string[],
  io: VanillaCliIo = {},
): Promise<ExitCode> {
  const startedAt = Date.now();
  const out = io.stdout ?? ((s: string) => process.stdout.write(s));
  const err = io.stderr ?? ((s: string) => process.stderr.write(s));
  const cwd = resolve(io.cwd ?? process.cwd());
  const json = argv.includes("--json");
  const verbose = argv.includes("-v") || argv.includes("--verbose");
  let cmd = argv.find((t) => !t.startsWith("-")) ?? "vanilla";
  const sendJson = (env: CliJsonEnvelope): void => out(`${JSON.stringify(env, null, 2)}\n`);

  try {
    const { values: v, positionals } = parseArgs({
      args: [...argv],
      allowPositionals: true,
      strict: true,
      options: OPTS,
    });
    const [sub, entry, extra] = positionals;
    if (sub === undefined || extra !== undefined)
      failUsage("Usage: lion-report-vanilla <build|check|catalog> ...");
    cmd = sub;
    if (sub === "catalog") {
      if (v.prompt && v["json-schema"])
        failUsage("Cannot specify both --prompt and --json-schema.");
      const cat = createBuiltinCatalog();
      out(
        v["json-schema"]
          ? `${JSON.stringify(exportCatalogJsonSchema(cat, v.primitive), null, 2)}\n`
          : formatCatalogPrompt(cat, v.primitive),
      );
      return 0;
    }
    if (entry === undefined) failUsage(`Missing <entry> argument for "${sub}".`);
    if (sub !== "check" && sub !== "build")
      failUsage(`Unknown command "${sub}"; vanilla supports build, check, catalog.`);
    if (sub === "build" && v.toc && v["no-toc"])
      failUsage("Cannot specify both --toc and --no-toc.");
    if (v.lang !== undefined && v.lang !== "zh" && v.lang !== "en")
      failUsage(`Invalid --lang "${v.lang}"; expected zh or en.`);

    const entryPath = resolve(cwd, entry);
    const shared = {
      entryPath,
      altPath: v.alt ? resolve(cwd, v.alt) : undefined,
      theme: v.theme,
      template: v.template,
      configPath: v.config ? resolve(cwd, v.config) : undefined,
      projectRoot: cwd,
    };
    const built =
      sub === "build"
        ? await buildReport({
            ...shared,
            outputPath:
              v.output === undefined ? undefined : v.output === "-" ? "-" : resolve(cwd, v.output),
            lang: v.lang,
            toc: v.toc ? true : v["no-toc"] ? false : undefined,
            keepFailedPath: v["keep-failed"] ? resolve(cwd, v["keep-failed"]) : undefined,
          })
        : undefined;
    const checked = built === undefined ? await checkReport(shared) : undefined;
    const info = built ?? checked;
    if (info === undefined) return 3;
    const path = built ? built.outputPath : entryPath;
    const summary = built
      ? `${path} (${built.bytes} B, ${info.lang}, ${info.theme}/${info.template})`
      : `${path} (${info.lang}, ${info.theme}/${info.template}, ${info.diagnostics.length} warning(s))`;
    if (v.json)
      sendJson({
        ok: true,
        command: sub,
        exitCode: 0,
        summary,
        output: {
          path,
          ...(built ? { bytes: built.bytes } : {}),
          lang: info.lang,
          theme: info.theme,
          template: info.template,
        },
        diagnostics: info.diagnostics,
        metrics: { durationMs: Date.now() - startedAt },
      });
    else out(`✓ ${sub}: ${summary}\n`);
    return 0;
  } catch (error) {
    const parseErr =
      error instanceof TypeError &&
      "code" in error &&
      String(error.code).startsWith("ERR_PARSE_ARGS_");
    const exitCode: ExitCode = parseErr ? 2 : error instanceof LionReportError ? error.exitCode : 3;
    const code = parseErr
      ? "cli-syntax-error"
      : error instanceof LionReportError
        ? error.code
        : "unexpected-error";
    const message = error instanceof Error ? error.message : String(error);
    const diagnostics: readonly Diagnostic[] =
      error instanceof LionReportError && error.diagnostics.length > 0
        ? error.diagnostics
        : [{ severity: "error", code, message }];
    if (json) {
      sendJson({
        ok: false,
        command: cmd,
        exitCode,
        summary: message,
        diagnostics,
        metrics: { durationMs: Date.now() - startedAt },
      });
    } else {
      const hint = error instanceof LionReportError ? error.hint : undefined;
      const body = diagnostics
        .map(
          (d, i) =>
            `[FAIL] ${d.code} | ${d.file ? (d.line ? `${d.file}:${d.line}` : d.file) : (d.tag ?? "")}: ${d.message}`.replace(
              " | : ",
              " | ",
            ) +
            ((d.hint ?? (i === 0 ? hint : undefined))
              ? `\n  ↳ 修复: ${d.hint ?? (i === 0 ? hint : undefined)}`
              : ""),
        )
        .join("\n");
      err(`${verbose ? body : capUtf8(body)}\n`);
    }
    return exitCode;
  }
}

const entry = process.argv[1];
if (
  entry !== undefined &&
  existsSync(entry) &&
  realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))
) {
  process.exitCode = await runVanillaCli(process.argv.slice(2));
}
