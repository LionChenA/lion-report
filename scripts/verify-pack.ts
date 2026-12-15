/**
 * Fast offline tarball inventory & Node 24+ `node_modules` Type-Stripping smoke gate.
 *
 * Scope boundary: extracts the packed `.tgz` into `<repo>/.pack-verify-<pid>/consumer/node_modules/lion-report`
 * so Node enforces real `node_modules` ESM execution rules (catching uncompiled `.ts` or missing `dist/` assets)
 * while resolving third-party dependencies offline from ancestor `<repo>/node_modules`.
 * True standalone npm install isolation is verified separately in M3 (`tests/e2e/pack-npx-acceptance.test.ts`).
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));

function collectFiles(rootDir: string): string[] {
  const entries = readdirSync(rootDir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(rootDir, join(entry.parentPath, entry.name)).replaceAll("\\", "/"))
    .sort();
}

function runPnpmPack(destinationDir: string): string {
  const isWin = process.platform === "win32";
  const result = spawnSync(
    isWin ? "pnpm.cmd" : "pnpm",
    ["pack", "--pack-destination", destinationDir],
    {
      cwd: REPO_ROOT,
      encoding: "utf8",
      shell: isWin,
      stdio: ["ignore", "pipe", "inherit"],
      env: {
        ...process.env,
        npm_config_manage_package_manager_versions: "false",
      },
    },
  );
  if (result.status !== 0) {
    throw new Error(`pnpm pack failed with exit code ${String(result.status)}`);
  }
  const tgz = readdirSync(destinationDir).find((name) => name.endsWith(".tgz"));
  if (tgz === undefined) {
    throw new Error(`No .tgz tarball produced in ${destinationDir}`);
  }
  return join(destinationDir, tgz);
}

function verifyPack(): void {
  const scratchDir = join(REPO_ROOT, `.pack-verify-${String(process.pid)}`);
  rmSync(scratchDir, { recursive: true, force: true });
  mkdirSync(scratchDir, { recursive: true });

  try {
    const tarballPath = runPnpmPack(scratchDir);
    const extractDir = join(scratchDir, "extracted");
    mkdirSync(extractDir, { recursive: true });

    // Pass repo-relative POSIX paths so Windows Git Bash GNU tar never misinterprets `C:\` as a remote host.
    const relTarball = relative(REPO_ROOT, tarballPath).replaceAll("\\", "/");
    const relExtract = relative(REPO_ROOT, extractDir).replaceAll("\\", "/");
    execFileSync("tar", ["-xzf", relTarball, "-C", relExtract], {
      cwd: REPO_ROOT,
      stdio: "inherit",
    });

    const nodeModulesParent = join(scratchDir, "consumer", "node_modules");
    mkdirSync(nodeModulesParent, { recursive: true });
    const installedPkgDir = join(nodeModulesParent, "lion-report");
    renameSync(join(extractDir, "package"), installedPkgDir);

    const shippedFiles = collectFiles(installedPkgDir);
    const leakedCache = shippedFiles.filter(
      (file) => file.includes(".astro/") || file.includes(".vite/"),
    );
    if (leakedCache.length > 0) {
      throw new Error(`Tarball leaked bundler cache files: ${leakedCache.join(", ")}`);
    }

    const leakedRuntimeTs = shippedFiles.filter(
      (file) => file.endsWith(".ts") && !file.endsWith(".d.ts"),
    );
    if (leakedRuntimeTs.length > 0) {
      throw new Error(
        `Tarball shipped uncompiled .ts runtime files (breaks node_modules execution): ${leakedRuntimeTs.join(", ")}`,
      );
    }

    const installedCli = join(installedPkgDir, "dist", "bin", "cli.js");
    if (!existsSync(installedCli)) {
      throw new Error(`Packed CLI entry missing at ${installedCli}`);
    }

    for (const requiredFile of [
      "dist/core/index.js",
      "dist/cordis/index.js",
      "dist/vite/index.js",
      "dist/vite/workbench-client.js",
      "locales/en.json",
      "locales/zh.json",
    ]) {
      if (!shippedFiles.includes(requiredFile)) {
        throw new Error(`Tarball missing required shipped artifact: ${requiredFile}`);
      }
    }

    const catalogOut = execFileSync(process.execPath, [installedCli, "catalog", "--prompt"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
    });
    if (!catalogOut.includes("Callout")) {
      throw new Error("Packed CLI `catalog --prompt` did not output built-in Callout card");
    }

    execFileSync(
      process.execPath,
      [installedCli, "check", join(REPO_ROOT, "fixtures", "prose-basic.md")],
      {
        cwd: REPO_ROOT,
        stdio: "inherit",
      },
    );

    process.stdout.write(
      `✓ pack:verify: ${String(shippedFiles.length)} files clean, node_modules CLI smoke check passed\n`,
    );
  } finally {
    rmSync(scratchDir, { recursive: true, force: true });
  }
}

verifyPack();
