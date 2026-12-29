import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runCli } from "../../src/bin/cli.ts";

const tempDirs: string[] = [];
const SAMPLE_DESIGN_MD = readFileSync(
  join(process.cwd(), "assets", "themes", "editorial", "DESIGN.md"),
  "utf8",
);

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

async function captureCli(argv: readonly string[], cwd: string) {
  let stdout = "";
  let stderr = "";
  const exitCode = await runCli(argv, {
    cwd,
    stdout: (chunk) => {
      stdout += chunk;
    },
    stderr: (chunk) => {
      stderr += chunk;
    },
  });
  return { exitCode, stdout, stderr };
}

async function createLocalThemeAsset(dir: string): Promise<string> {
  const themeDir = join(dir, "local-theme");
  await mkdir(themeDir, { recursive: true });
  await writeFile(
    join(themeDir, "manifest.json"),
    JSON.stringify({
      schemaVersion: "0.1",
      id: "@acme/warm",
      kind: "theme",
      version: "1.0.0",
      description: "Warm local theme",
      license: "MIT",
      author: "Acme",
      engines: { lionReport: ">=0.1.0", tokenContract: "0.1" },
    }),
    "utf8",
  );
  await writeFile(join(themeDir, "DESIGN.md"), SAMPLE_DESIGN_MD, "utf8");
  return themeDir;
}

describe("CLI asset lifecycle commands (add / update / remove / assets eject)", () => {
  it("routes add, assets, assets eject, update, and remove cleanly through @cordisjs/cli", async () => {
    const projectDir = await makeTempDir("lr-cli-assets-");
    const sourceDir = await makeTempDir("lr-cli-src-");
    const themeDir = await createLocalThemeAsset(sourceDir);

    // 1. `lion-report add <local-dir> --json`
    const addRes = await captureCli(["add", themeDir, "--json"], projectDir);
    expect(addRes.exitCode).toBe(0);
    const addJson = JSON.parse(addRes.stdout) as { ok: boolean; command: string };
    expect(addJson.ok).toBe(true);
    expect(addJson.command).toBe("add");

    // 2. `lion-report assets themes --json` still lists themes cleanly
    const listRes = await captureCli(["assets", "themes", "--json"], projectDir);
    expect(listRes.exitCode).toBe(0);
    expect(listRes.stdout).toContain("@acme/warm");

    // 3. `lion-report update --all --json` succeeds for synced asset
    const updRes = await captureCli(["update", "--all", "--json"], projectDir);
    expect(updRes.exitCode).toBe(0);

    // 4. `lion-report assets eject` without target exits 2
    const ejectMissing = await captureCli(["assets", "eject", "--json"], projectDir);
    expect(ejectMissing.exitCode).toBe(2);

    // 5. `lion-report assets eject @acme/warm --json` detaches to local
    const ejectRes = await captureCli(["assets", "eject", "@acme/warm", "--json"], projectDir);
    expect(ejectRes.exitCode).toBe(0);
    expect(ejectRes.stdout).toContain("synced -> local");

    // 6. `lion-report remove @acme/warm --json` removes installed asset
    const rmRes = await captureCli(["remove", "@acme/warm", "--json"], projectDir);
    expect(rmRes.exitCode).toBe(0);
    expect(rmRes.stdout).toContain("removed theme @acme/warm");
  });
});
