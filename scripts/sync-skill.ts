import { existsSync, realpathSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createBuiltinCatalog, formatCatalogPrompt } from "../src/core/catalog/index.ts";
import { errnoStyleCode } from "../src/core/build/fs-utils.ts";
import { LionReportError } from "../src/core/errors.ts";
import type { ExitCode } from "../src/core/types.ts";

const BEGIN_MARKER = "<!-- catalog:begin -->";
const END_MARKER = "<!-- catalog:end -->";

export interface SyncSkillIo {
  readonly stdout?: ((chunk: string) => void) | undefined;
  readonly stderr?: ((chunk: string) => void) | undefined;
}

export function defaultSkillPath(): string {
  return join(homedir(), ".agents", "packages", "lion-report", "SKILL.md");
}

export function syncSkillContent(markdown: string): string {
  const beginIndex = markdown.indexOf(BEGIN_MARKER);
  const endIndex = markdown.indexOf(END_MARKER);
  if (beginIndex === -1 || endIndex === -1 || endIndex < beginIndex + BEGIN_MARKER.length) {
    throw new LionReportError({
      code: "skill-markers-missing",
      exitCode: 2,
      message: `Target SKILL.md must contain ${BEGIN_MARKER} ... ${END_MARKER} markers.`,
    });
  }
  const before = markdown.slice(0, beginIndex + BEGIN_MARKER.length);
  const after = markdown.slice(endIndex);
  const card = formatCatalogPrompt(createBuiltinCatalog()).trimEnd();
  return `${before}\n${card}\n${after}`;
}

export async function runSyncSkill(
  argv: readonly string[],
  io: SyncSkillIo = {},
): Promise<ExitCode> {
  const writeOut = io.stdout ?? ((chunk: string) => process.stdout.write(chunk));
  const writeErr = io.stderr ?? ((chunk: string) => process.stderr.write(chunk));

  const normalizedArgv = argv[0] === "--" ? argv.slice(1) : [...argv];
  let parsed;
  try {
    parsed = parseArgs({
      args: [...normalizedArgv],
      allowPositionals: false,
      strict: true,
      options: {
        check: { type: "boolean" },
        target: { type: "string" },
      },
    });
  } catch (error) {
    writeErr(
      `[FAIL] cli-syntax-error | ${error instanceof Error ? error.message : String(error)}\n`,
    );
    return 2;
  }

  const targetPath = resolve(parsed.values.target ?? defaultSkillPath());
  let current: string;
  try {
    current = await readFile(targetPath, "utf8");
  } catch (error) {
    const exitCode: ExitCode = errnoStyleCode(error) === "ENOENT" ? 2 : 3;
    const code = errnoStyleCode(error) === "ENOENT" ? "skill-target-missing" : "skill-io-error";
    writeErr(
      `[FAIL] ${code} | ${targetPath}: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    return exitCode;
  }

  try {
    const next = syncSkillContent(current);
    if (parsed.values.check === true) {
      if (next !== current) {
        writeErr(
          `[FAIL] skill-drift | ${targetPath}: catalog block is out of sync; run sync:skill to update.\n`,
        );
        return 1;
      }
      writeOut(`✓ sync-skill: ${targetPath} is up to date\n`);
      return 0;
    }

    if (next !== current) {
      await writeFile(targetPath, next, "utf8");
      writeOut(`✓ sync-skill: updated ${targetPath}\n`);
    } else {
      writeOut(`✓ sync-skill: ${targetPath} already up to date\n`);
    }
    return 0;
  } catch (error) {
    if (error instanceof LionReportError) {
      writeErr(`[FAIL] ${error.code} | ${targetPath}: ${error.message}\n`);
      return error.exitCode;
    }
    writeErr(
      `[FAIL] unexpected-error | ${error instanceof Error ? error.message : String(error)}\n`,
    );
    return 3;
  }
}

const entry = process.argv[1];
if (
  entry !== undefined &&
  existsSync(entry) &&
  realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))
) {
  process.exitCode = await runSyncSkill(process.argv.slice(2));
}
