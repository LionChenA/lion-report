import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const SRC_CLI = join(REPO_ROOT, "src", "bin", "cli.ts");
const FIXTURE_ENTRY = join(REPO_ROOT, "fixtures", "prose-basic.md");

function runDeterminismCheck(): void {
  const workDir = mkdtempSync(join(tmpdir(), "lr-det-"));

  try {
    const outA = join(workDir, "a.html");
    const outB = join(workDir, "b.html");

    execFileSync(
      process.execPath,
      [SRC_CLI, "build", FIXTURE_ENTRY, "-o", outA, "--template", "brief", "--theme", "editorial"],
      {
        cwd: REPO_ROOT,
        stdio: "inherit",
        env: { ...process.env, TZ: "UTC", LC_ALL: "C" },
      },
    );

    execFileSync(
      process.execPath,
      [SRC_CLI, "build", FIXTURE_ENTRY, "-o", outB, "--template", "brief", "--theme", "editorial"],
      {
        cwd: REPO_ROOT,
        stdio: "inherit",
        env: { ...process.env, TZ: "Asia/Tokyo", LC_ALL: "en_US.UTF-8" },
      },
    );

    const shaA = createHash("sha256").update(readFileSync(outA)).digest("hex");
    const shaB = createHash("sha256").update(readFileSync(outB)).digest("hex");

    process.stdout.write(`Determinism SHA-256 A: ${shaA}\n`);
    process.stdout.write(`Determinism SHA-256 B: ${shaB}\n`);

    if (shaA !== shaB) {
      throw new Error(`Byte-determinism check failed: ${shaA} !== ${shaB}`);
    }
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

runDeterminismCheck();
