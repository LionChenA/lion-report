import type { Diagnostic, ExitCode } from "./types.ts";

export interface LionReportErrorOptions {
  readonly code: string;
  readonly exitCode: ExitCode;
  readonly message: string;
  readonly diagnostics?: readonly Diagnostic[] | undefined;
  readonly hint?: string | undefined;
}

/** Domain error carrying the S-03 exit-code tier and structured diagnostics for CLI envelopes. */
export class LionReportError extends Error {
  readonly code: string;
  readonly exitCode: ExitCode;
  readonly diagnostics: readonly Diagnostic[];
  readonly hint?: string | undefined;

  constructor(options: LionReportErrorOptions) {
    super(options.message);
    this.name = "LionReportError";
    this.code = options.code;
    this.exitCode = options.exitCode;
    this.diagnostics = options.diagnostics ?? [];
    this.hint = options.hint;
  }
}

/** Exhaustive-variant guard: the compiler proves `value` is `never` at every call site. */
export function assertNever(value: never): never {
  throw new Error(`Unhandled variant: ${String(value)}`);
}
