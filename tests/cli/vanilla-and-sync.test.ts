import { mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isMainThread } from "node:worker_threads";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runVanillaCli } from "../../src/bin/vanilla.ts";
import { checkReport, cleanTempWorkspaces, initReportWorkspace } from "../../src/core/index.ts";
import type { CliJsonEnvelope } from "../../src/core/index.ts";
import { runSyncSkill, syncSkillContent } from "../../scripts/sync-skill.ts";

const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
let workspace: string;
let prevCwd: string;
let prevTmp: string | undefined;

async function collectTsFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await collectTsFiles(full)));
    else if (entry.name.endsWith(".ts")) files.push(full);
  }
  return files;
}

beforeEach(async () => {
  prevCwd = process.cwd();
  prevTmp = process.env["TMPDIR"];
  workspace = await realpath(await mkdtemp(join(tmpdir(), "lr-vanilla-sync-")));
  const isoTmp = join(workspace, "tmp");
  await mkdir(isoTmp, { recursive: true });
  process.env["TMPDIR"] = isoTmp;
  if (isMainThread) process.chdir(workspace);
});

afterEach(async () => {
  if (isMainThread) process.chdir(prevCwd);
  if (prevTmp === undefined) delete process.env["TMPDIR"];
  else process.env["TMPDIR"] = prevTmp;
  await rm(workspace, { recursive: true, force: true });
});

describe("zero-Cordis vanilla entrypoint and pure core invariants", () => {
  it("contains zero cordis or @cordisjs/cli imports in src/core and src/bin/vanilla.ts", async () => {
    const targets = [
      ...(await collectTsFiles(join(REPO_ROOT, "src", "core"))),
      join(REPO_ROOT, "src", "bin", "vanilla.ts"),
    ];
    for (const file of targets) {
      const source = await readFile(file, "utf8");
      expect(source).not.toMatch(/from\s+["'](?:cordis|@cordisjs\/cli)["']/);
      expect(source).not.toMatch(/from\s+["'][^"']*\/cordis\b/);
    }
  });

  it("runs catalog, check, and real 2x2 build with identical 0/1/2 exit codes and JSON envelopes", async () => {
    await initReportWorkspace({
      targetDir: workspace,
      template: "brief",
      lang: "zh",
      userConfigDir: join(workspace, "no-user"),
    });

    const catOut: string[] = [];
    expect(
      await runVanillaCli(["catalog", "--primitive", "KpiGrid"], { stdout: (c) => catOut.push(c) }),
    ).toBe(0);
    expect(catOut.join("")).toContain("### KpiGrid");

    const chkOut: string[] = [];
    expect(
      await runVanillaCli(["check", "report.mdx", "--json"], {
        cwd: workspace,
        stdout: (c) => chkOut.push(c),
      }),
    ).toBe(0);
    const chkEnv = JSON.parse(chkOut.join("")) as CliJsonEnvelope;
    expect(chkEnv).toMatchObject({ ok: true, command: "check", exitCode: 0 });

    const outHtml = join(workspace, "vanilla-out.html");
    const bldOut: string[] = [];
    expect(
      await runVanillaCli(["build", "report.mdx", "-o", outHtml, "--theme", "technical"], {
        cwd: workspace,
        stdout: (c) => bldOut.push(c),
      }),
    ).toBe(0);
    expect(bldOut.join("")).toContain("✓ build:");
    expect(await readFile(outHtml, "utf8")).toMatch(/#f6f8fa/i);

    await writeFile(join(workspace, "bad.mdx"), "---\ntitle: bad\n---\n\n<FakeTag />\n");
    const badErr: string[] = [];
    expect(
      await runVanillaCli(["check", "bad.mdx"], { cwd: workspace, stderr: (c) => badErr.push(c) }),
    ).toBe(1);
    expect(badErr.join("")).toContain("[FAIL] unknown-tag");
    expect(badErr.join("")).toContain("  ↳ Fix:");

    const badErrZh: string[] = [];
    expect(
      await runVanillaCli(["check", "bad.mdx", "--ui-lang", "zh"], {
        cwd: workspace,
        stderr: (c) => badErrZh.push(c),
      }),
    ).toBe(1);
    expect(badErrZh.join("")).toContain("  ↳ 修复:");

    const dashOut: string[] = [];
    expect(
      await runVanillaCli(["build", "report.mdx", "-o", "-", "--json"], {
        cwd: workspace,
        stdout: (c) => dashOut.push(c),
      }),
    ).toBe(2);
    expect((JSON.parse(dashOut.join("")) as CliJsonEnvelope).diagnostics[0]?.code).toBe(
      "invalid-output-path",
    );

    const syntaxErr: string[] = [];
    expect(
      await runVanillaCli(["check", "--unknown-flag"], { stderr: (c) => syntaxErr.push(c) }),
    ).toBe(2);
    expect(syntaxErr.join("")).toContain("cli-syntax-error");
  }, 120_000);
});

describe("workspace helpers and sync-skill script", () => {
  it("scaffolds a valid workspace with initReportWorkspace and guards overwrite unless force is set", async () => {
    const noUserDir = join(workspace, "no-user");
    const res = await initReportWorkspace({
      targetDir: workspace,
      template: "research",
      lang: "en",
      userConfigDir: noUserDir,
    });
    expect((await stat(res.reportPath)).isFile()).toBe(true);
    expect((await stat(res.configPath)).isFile()).toBe(true);
    const preflight = await checkReport({ entryPath: res.reportPath, projectRoot: workspace });
    expect(preflight.lang).toBe("en");
    expect(preflight.template).toBe("research");

    await expect(
      initReportWorkspace({ targetDir: workspace, userConfigDir: noUserDir }),
    ).rejects.toMatchObject({
      code: "init-target-exists",
      exitCode: 2,
    });
    const forced = await initReportWorkspace({
      targetDir: workspace,
      template: "brief",
      lang: "zh",
      force: true,
      userConfigDir: noUserDir,
    });
    expect(forced.lang).toBe("zh");
    expect(forced.template).toBe("brief");
  });

  it("cleans only lion-report-job-* and optional lion-report-cache-* in cleanTempWorkspaces", async () => {
    await writeFile(join(workspace, "report.html"), "<html/>");
    await writeFile(join(workspace, "notes.md"), "# keep");
    const jobDir = join(workspace, "lion-report-job-123");
    const cacheDir = join(workspace, "lion-report-cache-456");
    await mkdir(jobDir);
    await mkdir(cacheDir);

    const first = await cleanTempWorkspaces({ tmpRoot: workspace });
    expect(first).toEqual({ removedCount: 1, removedPaths: [jobDir] });
    expect((await stat(cacheDir)).isDirectory()).toBe(true);

    const second = await cleanTempWorkspaces({ tmpRoot: workspace, includeCache: true });
    expect(second).toEqual({ removedCount: 1, removedPaths: [cacheDir] });
    expect((await stat(join(workspace, "report.html"))).isFile()).toBe(true);
    expect((await stat(join(workspace, "notes.md"))).isFile()).toBe(true);
  });

  it("synchronizes <!-- catalog:begin -->...<!-- catalog:end --> idempotently and detects drift on --check", async () => {
    const skillPath = join(workspace, "SKILL.md");
    const original =
      "# Lion Report\n\n<!-- catalog:begin -->\nstale\n<!-- catalog:end -->\n\nFooter prose.\n";
    await writeFile(skillPath, original, "utf8");

    const driftErr: string[] = [];
    expect(
      await runSyncSkill(["--check", "--target", skillPath], { stderr: (c) => driftErr.push(c) }),
    ).toBe(1);
    expect(driftErr.join("")).toContain("skill-drift");

    const syncOut: string[] = [];
    expect(await runSyncSkill(["--target", skillPath], { stdout: (c) => syncOut.push(c) })).toBe(0);
    const updated = await readFile(skillPath, "utf8");
    expect(updated).toContain("### Callout");
    expect(updated).toContain("### Badge");
    expect(updated).toContain("Footer prose.\n");
    expect(syncSkillContent(updated)).toBe(updated);

    const cleanOut: string[] = [];
    expect(
      await runSyncSkill(["--check", "--target", skillPath], { stdout: (c) => cleanOut.push(c) }),
    ).toBe(0);
    expect(
      await runSyncSkill(["--", "--check", "--target", skillPath], {
        stdout: (c) => cleanOut.push(c),
      }),
    ).toBe(0);

    await writeFile(join(workspace, "broken-skill.md"), "# No markers here\n", "utf8");
    expect(
      await runSyncSkill(["--target", join(workspace, "broken-skill.md")], {
        stderr: () => undefined,
      }),
    ).toBe(2);
    expect(
      await runSyncSkill(["--target", join(workspace, "missing.md")], { stderr: () => undefined }),
    ).toBe(2);
  });
});
