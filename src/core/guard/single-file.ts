import { copyFile, mkdir, readdir, readFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import type { Diagnostic, GuardResult } from "../types.ts";
import { GUARD_ERROR_CODE, inspectSingleFileHtml, pushGuardFailure } from "./html-inspect.ts";

export { GUARD_ERROR_CODE, inspectSingleFileHtml };

const TAG_INVENTORY = "inventory";

export interface GuardOptions {
  readonly keepFailedPath?: string | undefined;
}

export async function guardSingleFile(
  outDir: string,
  options?: GuardOptions,
): Promise<GuardResult> {
  const diagnostics: Diagnostic[] = [];
  let files: string[] | undefined;
  try {
    const entries = await readdir(outDir, { recursive: true, withFileTypes: true });
    files = entries
      .filter((entry) => entry.isFile())
      .map((entry) => relative(outDir, join(entry.parentPath, entry.name)).replaceAll("\\", "/"))
      .sort();
  } catch (error) {
    pushGuardFailure(
      diagnostics,
      TAG_INVENTORY,
      `cannot read output directory ${outDir}: ${error instanceof Error ? error.message : String(error)}`,
      "The build must create the job output directory before running the Single-File Guard.",
    );
  }
  let htmlPath: string | undefined;
  let bytes: number | undefined;
  if (files !== undefined) {
    if (files.length !== 1 || files[0] !== "index.html") {
      const listing =
        files.length === 0 ? "nothing" : `${files.length} file(s): ${files.join(", ")}`;
      pushGuardFailure(
        diagnostics,
        TAG_INVENTORY,
        `output inventory must be exactly [index.html], found ${listing}`,
        "The report compiler must inline everything into one index.html; no companion .js/.css/image/font/sourcemap file may remain.",
      );
    }
    if (files.includes("index.html")) {
      htmlPath = join(outDir, "index.html");
      const html = await readFile(htmlPath, "utf8");
      bytes = Buffer.byteLength(html, "utf8");
      diagnostics.push(...inspectSingleFileHtml(html));
    }
  }
  const ok = diagnostics.length === 0;
  const keepFailedPath = options?.keepFailedPath;
  if (!ok && keepFailedPath !== undefined && htmlPath !== undefined) {
    await mkdir(dirname(keepFailedPath), { recursive: true });
    await copyFile(htmlPath, keepFailedPath);
  }
  return { ok, htmlPath, bytes, diagnostics };
}
