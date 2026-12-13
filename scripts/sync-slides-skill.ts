import { existsSync } from "node:fs";
import { copyFile, mkdir, readdir, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const SRC_SLIDES = join(REPO_ROOT, "src", "slides");
const TARGET_SKILL = join(homedir(), ".agents", "packages", "lion-slides");
const TARGET_CORE = join(TARGET_SKILL, "scripts", "core");

export async function syncSlidesCore(
  targetCoreDir: string = TARGET_CORE,
): Promise<readonly string[]> {
  await mkdir(targetCoreDir, { recursive: true });
  const existing = await readdir(targetCoreDir);
  for (const name of existing) {
    if (name.endsWith(".ts") || name.endsWith(".swift")) {
      await rm(join(targetCoreDir, name));
    }
  }
  const files = (await readdir(SRC_SLIDES))
    .filter((n) => n.endsWith(".ts") || n.endsWith(".swift"))
    .sort();
  for (const file of files) {
    await copyFile(join(SRC_SLIDES, file), join(targetCoreDir, file));
  }
  const swiftSrc = join(SRC_SLIDES, "pdf2png.swift");
  const swiftDst = join(targetCoreDir, "..", "pdf2png.swift");
  if (existsSync(swiftSrc)) {
    await copyFile(swiftSrc, swiftDst);
  }
  return files;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const synced = await syncSlidesCore();
  process.stdout.write(
    `✓ sync-slides-skill: synced ${synced.length} core files to ${TARGET_CORE}\n`,
  );
}
