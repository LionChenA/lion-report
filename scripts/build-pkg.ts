import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const DIST_DIR = join(REPO_ROOT, "dist");
const TSC_BIN = join(REPO_ROOT, "node_modules", "typescript", "bin", "tsc");

async function buildPackage(): Promise<void> {
  await rm(DIST_DIR, { recursive: true, force: true });

  execFileSync(process.execPath, [TSC_BIN, "-p", "tsconfig.build.json"], {
    cwd: REPO_ROOT,
    stdio: "inherit",
  });

  for (const relBin of ["bin/cli.js", "bin/vanilla.js"]) {
    const target = join(DIST_DIR, relBin);
    if (existsSync(target)) {
      await chmod(target, 0o755);
    }
  }
}

await buildPackage();
