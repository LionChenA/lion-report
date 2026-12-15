import { mkdtemp, mkdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isMainThread } from "node:worker_threads";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Context } from "cordis";
import { Cli, Input } from "@cordisjs/cli";
import { z } from "zod";
import { runCli } from "../../src/bin/cli.ts";
import { ReportService, registerReportCommands } from "../../src/cordis/index.ts";
import { defineReportPrimitive } from "../../src/core/index.ts";
import type {
  CliJsonEnvelope,
  PrimitiveDefinition,
  ResolvedAsset,
  ThemeManifest,
} from "../../src/core/index.ts";

const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
let workspace: string;
let prevCwd: string;
let prevTmp: string | undefined;

function makeIo(cwd: string): {
  readonly stdout: string[];
  readonly stderr: string[];
  readonly io: {
    readonly cwd: string;
    readonly stdout: (chunk: string) => void;
    readonly stderr: (chunk: string) => void;
  };
} {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return {
    stdout,
    stderr,
    io: { cwd, stdout: (chunk) => stdout.push(chunk), stderr: (chunk) => stderr.push(chunk) },
  };
}

beforeEach(async () => {
  prevCwd = process.cwd();
  prevTmp = process.env["TMPDIR"];
  workspace = await realpath(await mkdtemp(join(tmpdir(), "lr-cli-test-")));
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

describe("lion-report CLI commands over real 2x2 matrix", () => {
  it("scaffolds with init, verifies with check, and compiles real 2x2 matrix with build", async () => {
    const cap1 = makeIo(workspace);
    expect(
      await runCli(["init", "--template", "research", "--lang", "en", "--json"], cap1.io),
    ).toBe(0);
    const initEnv = JSON.parse(cap1.stdout.join("")) as CliJsonEnvelope;
    expect(initEnv).toMatchObject({ ok: true, command: "init", exitCode: 0 });
    expect(initEnv.output).toMatchObject({ lang: "en", template: "research" });
    expect((await stat(join(workspace, ".lion-report", "guide.zh.mdx"))).isFile()).toBe(true);
    expect((await stat(join(workspace, ".lion-report", "guide.en.mdx"))).isFile()).toBe(true);
    expect((await stat(join(workspace, ".lion-report", "showcase.svg"))).isFile()).toBe(true);

    const capGuideCheck = makeIo(workspace);
    expect(
      await runCli(
        ["check", ".lion-report/guide.zh.mdx", "--alt", ".lion-report/guide.en.mdx", "--json"],
        capGuideCheck.io,
      ),
    ).toBe(0);

    const cap2 = makeIo(workspace);
    expect(await runCli(["init"], cap2.io)).toBe(2);
    expect(cap2.stderr.join("")).toContain("[FAIL] init-target-exists");

    const cap3 = makeIo(workspace);
    expect(await runCli(["check", "report.mdx", "--theme", "technical", "--json"], cap3.io)).toBe(
      0,
    );
    const checkEnv = JSON.parse(cap3.stdout.join("")) as CliJsonEnvelope;
    expect(checkEnv.output).toMatchObject({ lang: "en", theme: "technical", template: "research" });

    const outHtml = join(workspace, "out", "final.html");
    const cap4 = makeIo(workspace);
    expect(
      await runCli(
        [
          "build",
          "report.mdx",
          "-o",
          outHtml,
          "--theme",
          "editorial",
          "--template",
          "brief",
          "--toc",
        ],
        cap4.io,
      ),
    ).toBe(0);
    expect(cap4.stdout.join("")).toContain("✓ build:");
    const html = await readFile(outHtml, "utf8");
    expect(html).toContain("--color-background");
    expect(html).toContain('class="lr-toc-top"');
  }, 120_000);

  it("lists built-in assets via assets and themes alias, and prints catalog prompt/json-schema", async () => {
    const capAssets = makeIo(workspace);
    expect(await runCli(["assets", "--json"], capAssets.io)).toBe(0);
    const env = JSON.parse(capAssets.stdout.join("")) as CliJsonEnvelope;
    const rows = (env.output?.data ?? []) as readonly { kind: string; name: string }[];
    expect(
      rows
        .filter((r) => r.kind === "theme")
        .map((r) => r.name)
        .sort(),
    ).toEqual(["editorial", "technical"]);
    expect(
      rows
        .filter((r) => r.kind === "template")
        .map((r) => r.name)
        .sort(),
    ).toEqual(["brief", "research"]);
    expect(rows.filter((r) => r.kind === "component")).toHaveLength(7);

    const capThemes = makeIo(workspace);
    expect(await runCli(["themes"], capThemes.io)).toBe(0);
    expect(capThemes.stdout.join("")).toContain("editorial");
    expect(capThemes.stdout.join("")).toContain("technical");

    const capPrompt = makeIo(workspace);
    expect(await runCli(["catalog", "--primitive", "Callout"], capPrompt.io)).toBe(0);
    expect(capPrompt.stdout.join("")).toContain("### Callout");

    const capSchema = makeIo(workspace);
    expect(await runCli(["catalog", "--json-schema"], capSchema.io)).toBe(0);
    const schema = JSON.parse(capSchema.stdout.join("")) as { primitives: Record<string, unknown> };
    expect(Object.keys(schema.primitives)).toHaveLength(7);
  });

  it("removes only lion-report-job-* and optional lion-report-cache-* in clean", async () => {
    const isoTmp = join(workspace, "tmp");
    await mkdir(join(isoTmp, "lion-report-job-abc"), { recursive: true });
    await mkdir(join(isoTmp, "lion-report-cache-xyz"), { recursive: true });
    await mkdir(join(isoTmp, "keep-dir"), { recursive: true });
    await writeFile(join(isoTmp, "keep.html"), "<html></html>");

    const prevTmp = process.env["TMPDIR"];
    process.env["TMPDIR"] = isoTmp;
    try {
      expect(await runCli(["clean", "--json"], makeIo(workspace).io)).toBe(0);
      await expect(stat(join(isoTmp, "lion-report-job-abc"))).rejects.toThrow();
      expect((await stat(join(isoTmp, "lion-report-cache-xyz"))).isDirectory()).toBe(true);

      expect(await runCli(["clean", "--cache"], makeIo(workspace).io)).toBe(0);
      await expect(stat(join(isoTmp, "lion-report-cache-xyz"))).rejects.toThrow();
      expect((await stat(join(isoTmp, "keep-dir"))).isDirectory()).toBe(true);
      expect((await stat(join(isoTmp, "keep.html"))).isFile()).toBe(true);
    } finally {
      if (prevTmp === undefined) delete process.env["TMPDIR"];
      else process.env["TMPDIR"] = prevTmp;
    }
  });
});

describe("Cordis ReportService effect lifecycle", () => {
  it("registers plugin assets and primitives via ctx.effect and unregisters on fiber.dispose()", async () => {
    const themeDir = join(workspace, "plugin-theme");
    await mkdir(themeDir, { recursive: true });
    await writeFile(
      join(themeDir, "DESIGN.md"),
      await readFile(join(REPO_ROOT, "assets/themes/editorial/DESIGN.md"), "utf8"),
    );

    const pluginAsset: ResolvedAsset<ThemeManifest> = {
      manifest: {
        kind: "theme",
        schemaVersion: "0.1",
        id: "@plugin/sunset",
        version: "0.1.0",
        description: "plugin theme",
        license: "MIT",
        author: "test",
        engines: { lionReport: ">=0.1.0 <0.2.0", tokenContract: "0.1" },
      },
      id: "@plugin/sunset",
      shortName: "sunset",
      tier: 3,
      dirPath: themeDir,
      files: ["DESIGN.md"],
      ownershipState: "local",
      integrity: "sha256-0000000000000000000000000000000000000000000000000000000000000000",
    };
    const pluginPrimitive: PrimitiveDefinition = defineReportPrimitive({
      name: "Notice",
      kind: "block",
      description: "Plugin notice",
      propsSchema: z.strictObject({ label: z.string() }),
      slots: "markdown",
      tokens: ["colors.card"],
    });

    const ctx = new Context();
    const cli = new Cli(ctx, { name: "lion-report" });
    const report = new ReportService(ctx);
    registerReportCommands(cli, report, makeIo(workspace).io);

    await ctx.plugin((pCtx) => {
      pCtx.report.registerTheme(pluginAsset);
      pCtx.report.registerPrimitive(pluginPrimitive);
    });

    expect(report.getPluginAssets().map((a) => a.id)).toEqual(["@plugin/sunset"]);
    expect(report.getPluginPrimitives().map((p) => p.name)).toEqual(["Notice"]);

    const assetsJson = await cli.execute(new Input.Argv(["assets", "themes", "--json"]));
    expect(assetsJson).toContain("@plugin/sunset");
    const catOut = await cli.execute(new Input.Argv(["catalog", "--primitive", "Notice"]));
    expect(catOut).toContain("### Notice");

    await ctx.fiber.dispose();
    expect(report.getPluginAssets()).toEqual([]);
    expect(report.getPluginPrimitives()).toEqual([]);
  });
});
