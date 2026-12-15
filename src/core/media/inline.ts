import { readFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { LionReportError } from "../errors.ts";
import type { MediaOptimizer } from "../plugins/types.ts";

const EXTENSION_MIMES: ReadonlyMap<string, string> = new Map([
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".webp", "image/webp"],
  [".gif", "image/gif"],
  [".svg", "image/svg+xml"],
]);

const REMOTE_RE = /^(?:https?:)?\/\//i;
const WINDOWS_DRIVE_RE = /^[A-Za-z]:[\\/]/;
const DATA_URI_RE = /^data:/i;

const SVG_FORBIDDEN: readonly { readonly pattern: RegExp; readonly label: string }[] = [
  { pattern: /<script/i, label: "<script> tag" },
  { pattern: /\son[a-z]+\s*=/i, label: "on* event handler attribute" },
  { pattern: /<foreignObject/i, label: "<foreignObject> element" },
  { pattern: /javascript:/i, label: "javascript: URI" },
];

export interface MediaBudgetTracker {
  readonly maxImageBytes: number;
  readonly maxTotalImageBytes: number;
  /** Cumulative accepted bytes across every inline call sharing this tracker (primary + --alt). */
  usedTotalBytes: number;
}

export function createMediaBudgetTracker(limits: {
  readonly maxImageBytes: number;
  readonly maxTotalImageBytes: number;
}): MediaBudgetTracker {
  return {
    maxImageBytes: limits.maxImageBytes,
    maxTotalImageBytes: limits.maxTotalImageBytes,
    usedTotalBytes: 0,
  };
}

function mediaError(code: string, message: string, rawSrc: string): LionReportError {
  return new LionReportError({
    code,
    exitCode: 1,
    message,
    diagnostics: [{ severity: "error", code, message, tag: rawSrc }],
  });
}

function guardSrc(rawSrc: string): void {
  if (REMOTE_RE.test(rawSrc)) {
    throw mediaError(
      "remote-asset-forbidden",
      `Remote assets are forbidden in offline single-file reports: ${rawSrc}`,
      rawSrc,
    );
  }
  if (DATA_URI_RE.test(rawSrc)) {
    throw mediaError(
      "absolute-asset-path-forbidden",
      `data: URIs are forbidden; reference the local file to inline: ${rawSrc}`,
      rawSrc,
    );
  }
  if (rawSrc.startsWith("/") || rawSrc.startsWith("\\") || WINDOWS_DRIVE_RE.test(rawSrc)) {
    throw mediaError(
      "absolute-asset-path-forbidden",
      `Absolute asset paths are forbidden; use a path relative to the source file: ${rawSrc}`,
      rawSrc,
    );
  }
}

function extensionMime(rawSrc: string): string {
  const dot = rawSrc.lastIndexOf(".");
  const extension = dot === -1 ? "" : rawSrc.slice(dot).toLowerCase();
  const mime = EXTENSION_MIMES.get(extension);
  if (mime === undefined) {
    throw mediaError(
      "unsupported-asset-format",
      `Unsupported asset format "${extension || "(none)"}" in ${rawSrc} — allowed: .png .jpg .jpeg .webp .gif .svg`,
      rawSrc,
    );
  }
  return mime;
}

function assertSvgSafe(content: string, rawSrc: string): void {
  for (const rule of SVG_FORBIDDEN) {
    if (rule.pattern.test(content)) {
      throw mediaError(
        "unsafe-svg-forbidden",
        `SVG rejected: ${rule.label} found in ${rawSrc}`,
        rawSrc,
      );
    }
  }
}

export interface InlinedMedia {
  readonly rawSrc: string;
  readonly dataUri: string;
  readonly bytes: number;
  readonly absolutePath: string;
}

export async function inlineMediaFile(
  rawSrc: string,
  baseDir: string,
  budgetTracker: MediaBudgetTracker,
  mediaOptimizers?: readonly MediaOptimizer[],
): Promise<InlinedMedia> {
  guardSrc(rawSrc);
  let mime = extensionMime(rawSrc);
  const absolutePath = resolve(baseDir, rawSrc);
  let rawBuffer: Buffer;
  try {
    rawBuffer = await readFile(absolutePath);
  } catch {
    throw mediaError("asset-not-found", `Asset not found or unreadable: ${absolutePath}`, rawSrc);
  }

  if (mime === "image/svg+xml") {
    assertSvgSafe(rawBuffer.toString("utf8"), rawSrc);
  }

  let currentBytes: Uint8Array = rawBuffer;
  if (mediaOptimizers !== undefined && mediaOptimizers.length > 0) {
    const sorted = [...mediaOptimizers].sort((a, b) => a.priority - b.priority);
    const ext = extname(rawSrc).toLowerCase();
    for (const optimizer of sorted) {
      const optimized = await optimizer.optimize({
        bytes: currentBytes,
        mime,
        ext,
        sourcePath: absolutePath,
      });
      currentBytes = optimized.bytes;
      mime = optimized.mime;
    }
    if (mime === "image/svg+xml") {
      assertSvgSafe(Buffer.from(currentBytes).toString("utf8"), rawSrc);
    }
  }

  const size = currentBytes.byteLength;
  if (budgetTracker.maxImageBytes > 0 && size > budgetTracker.maxImageBytes) {
    throw mediaError(
      "asset-size-exceeded",
      `${rawSrc} is ${size} bytes, over the per-file limit ${budgetTracker.maxImageBytes}`,
      rawSrc,
    );
  }
  if (
    budgetTracker.maxTotalImageBytes > 0 &&
    budgetTracker.usedTotalBytes + size > budgetTracker.maxTotalImageBytes
  ) {
    throw mediaError(
      "asset-size-exceeded",
      `Cumulative asset bytes ${budgetTracker.usedTotalBytes + size} would exceed the total limit ${budgetTracker.maxTotalImageBytes}`,
      rawSrc,
    );
  }

  budgetTracker.usedTotalBytes += size;
  return {
    rawSrc,
    dataUri: `data:${mime};base64,${Buffer.from(currentBytes).toString("base64")}`,
    bytes: size,
    absolutePath,
  };
}

export interface ValidateMediaOptions {
  readonly baseDir: string;
  readonly maxImageBytes: number;
  readonly maxTotalImageBytes: number;
  /** Pass a shared tracker to enforce one cumulative budget across primary + --alt; its limits win. */
  readonly budgetTracker?: MediaBudgetTracker | undefined;
  readonly mediaOptimizers?: readonly MediaOptimizer[] | undefined;
}

export async function validateAndInlineMedia(
  refs: readonly string[],
  options: ValidateMediaOptions,
): Promise<readonly InlinedMedia[]> {
  const tracker = options.budgetTracker ?? createMediaBudgetTracker(options);
  const results: InlinedMedia[] = [];
  for (const ref of refs) {
    results.push(await inlineMediaFile(ref, options.baseDir, tracker, options.mediaOptimizers));
  }
  return results;
}
