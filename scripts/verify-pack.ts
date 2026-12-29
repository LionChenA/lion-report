/**
 * Fast offline tarball inventory & Node 24+ `node_modules` Type-Stripping smoke gate.
 *
 * Verifies:
 * 1. Root `lion-report` tarball ships compiled `dist/`, `assets/`, `locales/`, and `skills/lion-report/SKILL.md`,
 *    leaks zero `.vite/`, `docs/assets/`, `examples/`, or uncompiled `.ts` runtime files, and runs cleanly
 *    inside `node_modules/lion-report`.
 * 2. Both official workspace plugins (`@lion-report/plugin-vega`, `@lion-report/plugin-graphviz`) pack cleanly
 *    with compiled `dist/index.js`, `dist/index.d.ts`, `README.md`, `LICENSE`, and zero uncompiled `.ts`.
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

function runPnpmPack(packageDir: string, destinationDir: string): string {
  const isWin = process.platform === "win32";
  const result = spawnSync(
    isWin ? "pnpm.cmd" : "pnpm",
    ["pack", "--pack-destination", destinationDir],
    {
      cwd: packageDir,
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
    throw new Error(`pnpm pack failed in ${packageDir} with exit code ${String(result.status)}`);
  }
  const tgz = readdirSync(destinationDir).find((name) => name.endsWith(".tgz"));
  if (tgz === undefined) {
    throw new Error(`No .tgz tarball produced in ${destinationDir}`);
  }
  return join(destinationDir, tgz);
}

function extractTarball(tarballPath: string, extractDir: string): void {
  mkdirSync(extractDir, { recursive: true });
  const relTarball = relative(REPO_ROOT, tarballPath).replaceAll("\\", "/");
  const relExtract = relative(REPO_ROOT, extractDir).replaceAll("\\", "/");
  execFileSync("tar", ["-xzf", relTarball, "-C", relExtract], {
    cwd: REPO_ROOT,
    stdio: "inherit",
  });
}

function verifyWorkspacePluginPack(pluginRelDir: string, scratchRoot: string): number {
  const pluginDir = join(REPO_ROOT, pluginRelDir);
  const packOut = join(scratchRoot, pluginRelDir.replaceAll("/", "-"));
  mkdirSync(packOut, { recursive: true });
  const tgz = runPnpmPack(pluginDir, packOut);
  const extractDir = join(packOut, "extracted");
  extractTarball(tgz, extractDir);

  const shipped = collectFiles(join(extractDir, "package"));
  const leakedTs = shipped.filter((file) => file.endsWith(".ts") && !file.endsWith(".d.ts"));
  if (leakedTs.length > 0) {
    throw new Error(`${pluginRelDir} tarball leaked uncompiled .ts files: ${leakedTs.join(", ")}`);
  }
  for (const required of ["dist/index.js", "dist/index.d.ts", "README.md", "LICENSE"]) {
    if (!shipped.includes(required)) {
      throw new Error(`${pluginRelDir} tarball missing required artifact: ${required}`);
    }
  }
  return shipped.length;
}

function verifyPack(): void {
  const scratchDir = join(REPO_ROOT, `.pack-verify-${String(process.pid)}`);
  rmSync(scratchDir, { recursive: true, force: true });
  mkdirSync(scratchDir, { recursive: true });

  try {
    const tarballPath = runPnpmPack(REPO_ROOT, scratchDir);
    const extractDir = join(scratchDir, "extracted");
    extractTarball(tarballPath, extractDir);

    const nodeModulesParent = join(scratchDir, "consumer", "node_modules");
    mkdirSync(nodeModulesParent, { recursive: true });
    const installedPkgDir = join(nodeModulesParent, "lion-report");
    renameSync(join(extractDir, "package"), installedPkgDir);

    const shippedFiles = collectFiles(installedPkgDir);
    const leakedCache = shippedFiles.filter(
      (file) =>
        file.includes(".vite/") ||
        file.startsWith("docs/assets/") ||
        file.startsWith("examples/") ||
        file.startsWith(".scratch/"),
    );
    if (leakedCache.length > 0) {
      throw new Error(`Tarball leaked non-runtime files: ${leakedCache.join(", ")}`);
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
      "skills/lion-report/SKILL.md",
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

    const vegaCount = verifyWorkspacePluginPack("packages/plugin-vega", scratchDir);
    const dotCount = verifyWorkspacePluginPack("packages/plugin-graphviz", scratchDir);

    process.stdout.write(
      `✓ pack:verify: lion-report (${String(shippedFiles.length)} files), plugin-vega (${String(vegaCount)} files), plugin-graphviz (${String(dotCount)} files) clean\n`,
    );
  } finally {
    rmSync(scratchDir, { recursive: true, force: true });
  }
}

verifyPack();
