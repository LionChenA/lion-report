import { loadLocaleDictionary, translate } from "../core/i18n/index.ts";
import type { CliJsonEnvelope, Diagnostic, ExitCode } from "../core/types.ts";

export const MAX_TEXT_ERROR_BYTES = 2048;

export interface CliFailureFormatInput {
  readonly code: string;
  readonly message: string;
  readonly diagnostics?: readonly Diagnostic[] | undefined;
  readonly hint?: string | undefined;
  readonly verbose?: boolean | undefined;
  readonly uiLang?: string | undefined;
}

export interface CliJsonInput {
  readonly ok: boolean;
  readonly command: string;
  readonly exitCode: ExitCode;
  readonly summary: string;
  readonly output?: CliJsonEnvelope["output"] | undefined;
  readonly diagnostics?: readonly Diagnostic[] | undefined;
  readonly durationMs: number;
}

export function formatCliSuccessText(command: string, summary: string): string {
  return `✓ ${command}: ${summary}`;
}

export function formatCliJsonEnvelope(input: CliJsonInput): string {
  const envelope: CliJsonEnvelope = {
    ok: input.ok,
    command: input.command,
    exitCode: input.exitCode,
    summary: input.summary,
    ...(input.output !== undefined ? { output: input.output } : {}),
    diagnostics: [...(input.diagnostics ?? [])],
    metrics: { durationMs: input.durationMs },
  };
  return JSON.stringify(envelope, null, 2);
}

function formatDiagnosticBlock(d: Diagnostic, fixPrefix: string, fallbackHint?: string): string {
  const location =
    d.file !== undefined
      ? d.line !== undefined
        ? d.column !== undefined
          ? `${d.file}:${String(d.line)}:${String(d.column)}`
          : `${d.file}:${String(d.line)}`
        : d.file
      : d.line !== undefined
        ? `line ${String(d.line)}`
        : d.tag;
  const header =
    location !== undefined && location !== ""
      ? `[FAIL] ${d.code} | ${location}: ${d.message}`
      : `[FAIL] ${d.code} | ${d.message}`;
  const hint = d.hint ?? fallbackHint;
  return hint !== undefined && hint !== "" ? `${header}\n  ↳ ${fixPrefix}: ${hint}` : header;
}

function sliceUtf8ToBytes(text: string, maxBytes: number): string {
  if (maxBytes <= 0) return "";
  let totalBytes = 0;
  let result = "";
  for (const ch of text) {
    const size = Buffer.byteLength(ch, "utf8");
    if (totalBytes + size > maxBytes) break;
    result += ch;
    totalBytes += size;
  }
  return result;
}

export function formatCliFailureText(input: CliFailureFormatInput): string {
  const dict = loadLocaleDictionary(input.uiLang ?? "en");
  const fixPrefix = translate(dict, "cli.fixPrefix");
  const rawDiagnostics = input.diagnostics ?? [];
  const items: readonly Diagnostic[] =
    rawDiagnostics.length > 0
      ? rawDiagnostics
      : [{ severity: "error", code: input.code, message: input.message, hint: input.hint }];
  const blocks = items.map((diag, index) =>
    formatDiagnosticBlock(diag, fixPrefix, index === 0 ? input.hint : undefined),
  );
  const full = blocks.join("\n");
  if (input.verbose === true || Buffer.byteLength(full, "utf8") <= MAX_TEXT_ERROR_BYTES) {
    return full;
  }

  let included = 0;
  let running = "";
  for (let i = 0; i < blocks.length; i += 1) {
    const candidate = i === 0 ? (blocks[0] ?? "") : `${running}\n${blocks[i] ?? ""}`;
    const remaining = blocks.length - (i + 1);
    const suffix = `\n... (+${String(Math.max(1, remaining))} more, pass -v for full output)`;
    if (Buffer.byteLength(`${candidate}${suffix}`, "utf8") > MAX_TEXT_ERROR_BYTES) break;
    running = candidate;
    included = i + 1;
  }

  if (included > 0) {
    const remaining = Math.max(1, blocks.length - included);
    return `${running}\n... (+${String(remaining)} more, pass -v for full output)`;
  }

  const remaining = Math.max(1, blocks.length - 1);
  const suffix = `\n... (+${String(remaining)} more, pass -v for full output)`;
  const budget = MAX_TEXT_ERROR_BYTES - Buffer.byteLength(suffix, "utf8");
  return `${sliceUtf8ToBytes(blocks[0] ?? "", budget)}${suffix}`;
}
