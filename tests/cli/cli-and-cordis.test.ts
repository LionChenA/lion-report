import { mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isMainThread } from "node:worker_threads";
import { Cli, Input } from "@cordisjs/cli";
import { Context } from "cordis";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runCli } from "../../src/bin/cli.ts";
import { ReportService, registerReportCommands } from "../../src/cordis/index.ts";
import type { CliJsonEnvelope } from "../../src/core/index.ts";

const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
let workspace: string;
let prevCwd: string;
let prevTmp: string | undefined;

function makeIo(
  cwd: string,
  userConfigDir?: string,
): {
  readonly stdout: string[];
  readonly stderr: string[];
  readonly io: {
    readonly cwd: string;
    readonly userConfigDir: string;
    readonly stdout: (chunk: string) => void;
    readonly stderr: (chunk: string) => void;
  };
} {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return {
    stdout,
    stderr,
    io: {
      cwd,
      userConfigDir: userConfigDir ?? join(cwd, "no-user"),
      stdout: (chunk) => stdout.push(chunk),
      stderr: (chunk) => stderr.push(chunk),
    },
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
    expect(await readdir(join(workspace, ".lion-report"))).toEqual(["config.json"]);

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

  it("loads ~/.config/lion-report/config.json init.* seeds when io.userConfigDir is omitted (real CLI path)", async () => {
    const fakeHome = join(workspace, "fake-home");
    const homeCfgDir = join(fakeHome, ".config", "lion-report");
    await mkdir(homeCfgDir, { recursive: true });
    await writeFile(
      join(homeCfgDir, "config.json"),
      JSON.stringify({
        uiLang: "zh",
        init: { template: "research", theme: "technical", lang: "zh" },
      }),
      "utf8",
    );

    const prevHome = process.env["HOME"];
    const prevUserProfile = process.env["USERPROFILE"];
    process.env["HOME"] = fakeHome;
    process.env["USERPROFILE"] = fakeHome;
    try {
      const seededTarget = join(workspace, "seeded-project");
      const stdout: string[] = [];
      const stderr: string[] = [];
      const exitCode = await runCli(["init", seededTarget, "--json"], {
        cwd: workspace,
        stdout: (c) => stdout.push(c),
        stderr: (c) => stderr.push(c),
      });
      expect(exitCode, stderr.join("")).toBe(0);
      const env = JSON.parse(stdout.join("")) as CliJsonEnvelope;
      expect(env.output).toMatchObject({ lang: "zh", template: "research" });

      const projectCfg = JSON.parse(
        await readFile(join(seededTarget, ".lion-report", "config.json"), "utf8"),
      ) as { defaults?: { lang?: string; template?: string; theme?: string } };
      expect(projectCfg.defaults).toEqual({
        lang: "zh",
        template: "research",
        theme: "technical",
      });
    } finally {
      if (prevHome === undefined) delete process.env["HOME"];
      else process.env["HOME"] = prevHome;
      if (prevUserProfile === undefined) delete process.env["USERPROFILE"];
      else process.env["USERPROFILE"] = prevUserProfile;
    }
  }, 60_000);

  it("lists built-in assets via assets and themes alias, and prints catalog prompt/json-schema", async () => {
    const capAssets = makeIo(workspace);
    expect(await runCli(["assets", "--json"], capAssets.io)).toBe(0);
    const env = JSON.parse(capAssets.stdout.join("")) as CliJsonEnvelope;
    const rows = (env.output?.data ?? []) as readonly {
      kind: string;
      name: string;
      tier: number;
    }[];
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
    expect(rows.every((r) => r.tier === 4)).toBe(true);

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

  it("supports --ui-lang / userConfigDir uiLang precedence, --ignore-engines downgrade, and config.plugins CLI mounting", async () => {
    await mkdir(join(workspace, ".lion-report"), { recursive: true });
    await writeFile(
      join(workspace, "bad.mdx"),
      "---\ntitle: Bad\nlang: en\n---\n\n<UnknownCliTag />\n",
      "utf8",
    );

    const prevLangEnv = process.env["LION_REPORT_LANG"];
    delete process.env["LION_REPORT_LANG"];
    try {
      const capEn = makeIo(workspace);
      expect(await runCli(["check", "bad.mdx"], capEn.io)).toBe(1);
      expect(capEn.stderr.join("")).toContain("  ↳ Fix:");

      const zhUserDir = join(workspace, "zh-user-cfg");
      await mkdir(zhUserDir, { recursive: true });
      await writeFile(join(zhUserDir, "config.json"), JSON.stringify({ uiLang: "zh" }), "utf8");
      const capUserZh = makeIo(workspace, zhUserDir);
      expect(await runCli(["check", "bad.mdx"], capUserZh.io)).toBe(1);
      expect(capUserZh.stderr.join("")).toContain("  ↳ 修复:");

      const capOverrideEn = makeIo(workspace, zhUserDir);
      expect(await runCli(["check", "bad.mdx", "--ui-lang", "en"], capOverrideEn.io)).toBe(1);
      expect(capOverrideEn.stderr.join("")).toContain("  ↳ Fix:");

      const capZh = makeIo(workspace);
      expect(await runCli(["check", "bad.mdx", "--ui-lang", "zh"], capZh.io)).toBe(1);
      expect(capZh.stderr.join("")).toContain("  ↳ 修复:");
    } finally {
      if (prevLangEnv === undefined) delete process.env["LION_REPORT_LANG"];
      else process.env["LION_REPORT_LANG"] = prevLangEnv;
    }

    // Missing plugin in config.json -> `plugin-not-found` (exit 2)
    await writeFile(
      join(workspace, ".lion-report", "config.json"),
      JSON.stringify({ plugins: ["./missing-plugin.mjs"] }),
      "utf8",
    );
    const capMissing = makeIo(workspace);
    expect(await runCli(["catalog"], capMissing.io)).toBe(2);
    expect(capMissing.stderr.join("")).toContain("plugin-not-found");

    // Local Cordis plugin with schema validation + static component
    await writeFile(
      join(workspace, "custom-plugin.mjs"),
      [
        'import { z } from "zod";',
        "export const customPlugin = {",
        '  name: "test-custom-plugin",',
        '  inject: ["report"],',
        "  Config: z.object({ prefix: z.string().min(1) }).strict(),",
        "  apply(ctx, cfg) {",
        "    ctx.report.registerStaticComponent({",
        '      id: "@acme/chip",',
        '      tagName: "AcmeChip",',
        '      componentKind: "inline",',
        '      description: "Acme inline chip",',
        '      slots: "inline-text",',
        "      tokens: [],",
        '      jsonSchema: { type: "object", additionalProperties: false, properties: {} },',
        '      render: (_props, slotHtml) => `<span class="acme-chip">${cfg.prefix}:${slotHtml}</span>`,',
        "    });",
        "  },",
        "};",
        "export default customPlugin;",
      ].join("\n"),
      "utf8",
    );

    // Invalid plugin config tuple -> `plugin-config-invalid` (exit 2)
    await writeFile(
      join(workspace, ".lion-report", "config.json"),
      JSON.stringify({ plugins: [["./custom-plugin.mjs", { prefix: "" }]] }),
      "utf8",
    );
    const capInvalidCfg = makeIo(workspace);
    expect(await runCli(["catalog", "--ui-lang", "zh"], capInvalidCfg.io)).toBe(2);
    expect(capInvalidCfg.stderr.join("")).toContain("plugin-config-invalid");
    expect(capInvalidCfg.stderr.join("")).toContain("  ↳ 修复:");

    // Valid plugin config tuple + `engines.lionReport` mismatch downgraded via `--ignore-engines`
    await writeFile(
      join(workspace, ".lion-report", "config.json"),
      JSON.stringify({
        engines: { lionReport: ">=9.0.0" },
        plugins: [["./custom-plugin.mjs", { prefix: "ACME" }]],
      }),
      "utf8",
    );
    const capBlockedEngine = makeIo(workspace);
    expect(await runCli(["catalog"], capBlockedEngine.io)).toBe(2);
    expect(capBlockedEngine.stderr.join("")).toContain("engine-version-mismatch");

    const capCat = makeIo(workspace);
    expect(
      await runCli(["catalog", "--primitive", "AcmeChip", "--ignore-engines"], capCat.io),
    ).toBe(0);
    expect(capCat.stdout.join("")).toContain("### AcmeChip");

    await writeFile(
      join(workspace, "chip.mdx"),
      "---\ntitle: Chip Report\nlang: en\n---\n\nHello <AcmeChip>World</AcmeChip>!\n",
      "utf8",
    );
    const outChip = join(workspace, "chip.html");
    const capBuild = makeIo(workspace);
    expect(
      await runCli(["build", "chip.mdx", "-o", outChip, "--ignore-engines"], capBuild.io),
    ).toBe(0);
    expect(await readFile(outChip, "utf8")).toContain(
      '<lr-acme-chip><span class="acme-chip">ACME:World</span></lr-acme-chip>',
    );
  });

  it("removes only lion-report-job-* and optional lion-report-cache-* in clean", async () => {
    const isoTmp = join(workspace, "tmp");
    await mkdir(join(isoTmp, "lion-report-job-abc"), { recursive: true });
    await mkdir(join(isoTmp, "lion-report-cache-xyz"), { recursive: true });
    await mkdir(join(isoTmp, "keep-dir"), { recursive: true });
    await writeFile(join(isoTmp, "keep.html"), "<html></html>");

    const prevTmpDir = process.env["TMPDIR"];
    const prevTemp = process.env["TEMP"];
    const prevTmp = process.env["TMP"];
    process.env["TMPDIR"] = isoTmp;
    process.env["TEMP"] = isoTmp;
    process.env["TMP"] = isoTmp;
    try {
      expect(await runCli(["clean", "--json"], makeIo(workspace).io)).toBe(0);
      await expect(stat(join(isoTmp, "lion-report-job-abc"))).rejects.toThrow();
      expect((await stat(join(isoTmp, "lion-report-cache-xyz"))).isDirectory()).toBe(true);

      expect(await runCli(["clean", "--cache"], makeIo(workspace).io)).toBe(0);
      await expect(stat(join(isoTmp, "lion-report-cache-xyz"))).rejects.toThrow();
      expect((await stat(join(isoTmp, "keep-dir"))).isDirectory()).toBe(true);
      expect((await stat(join(isoTmp, "keep.html"))).isFile()).toBe(true);
    } finally {
      if (prevTmpDir === undefined) delete process.env["TMPDIR"];
      else process.env["TMPDIR"] = prevTmpDir;
      if (prevTemp === undefined) delete process.env["TEMP"];
      else process.env["TEMP"] = prevTemp;
      if (prevTmp === undefined) delete process.env["TMP"];
      else process.env["TMP"] = prevTmp;
    }
  });
});

describe("Cordis ReportService effect lifecycle", () => {
  it("registers plugin assetPacks and staticComponents via ctx.use / ctx.effect while preserving Tier-4 defaults and unregisters on fiber.dispose()", async () => {
    const themeDir = join(workspace, "plugin-theme");
    await mkdir(themeDir, { recursive: true });
    await writeFile(
      join(themeDir, "DESIGN.md"),
      await readFile(join(REPO_ROOT, "assets/themes/editorial/DESIGN.md"), "utf8"),
    );
    await writeFile(
      join(themeDir, "manifest.json"),
      JSON.stringify({
        kind: "theme",
        schemaVersion: "0.1",
        id: "@plugin/sunset",
        version: "0.1.0",
        description: "plugin theme",
        license: "MIT",
        author: "test",
        engines: { lionReport: ">=0.1.0 <0.2.0", tokenContract: "0.1" },
      }),
    );

    const ctx = new Context();
    const cli = new Cli(ctx, { name: "lion-report" });
    const report = new ReportService(ctx);
    registerReportCommands(cli, report, makeIo(workspace).io);

    const pluginFiber = await ctx.use((pCtx) => {
      pCtx.report.registerAssetPack({
        kind: "theme",
        dirPath: themeDir,
        tier: 3,
      });
      pCtx.report.registerStaticComponent({
        id: "@plugin/notice",
        tagName: "Notice",
        componentKind: "block",
        description: "Plugin notice",
        slots: "markdown",
        tokens: ["colors.card"],
        jsonSchema: {
          type: "object",
          additionalProperties: false,
          required: ["label"],
          properties: { label: { type: "string" } },
        },
        render: (props, slotHtml) =>
          `<aside class="plugin-notice" data-label="${String(props["label"] ?? "")}">${slotHtml}</aside>`,
      });
    });

    expect(report.toPipelineHooks().assetPacks?.map((a) => a.dirPath)).toEqual([themeDir]);
    expect(report.toPipelineHooks().staticComponents?.map((c) => c.tagName)).toEqual(["Notice"]);

    const assetsJson = await cli.execute(new Input.Argv(["assets", "themes", "--json"]));
    expect(assetsJson).toContain("@plugin/sunset");
    expect(assetsJson).toContain("@lion-report/editorial");
    expect(assetsJson).toContain("@lion-report/technical");

    const catOut = await cli.execute(new Input.Argv(["catalog", "--primitive", "Notice"]));
    expect(catOut).toContain("### Notice");

    const reportMdx = join(workspace, "plugin-notice.mdx");
    const reportOut = join(workspace, "plugin-notice.html");
    await writeFile(
      reportMdx,
      '---\ntitle: Plugin Notice\nlang: en\n---\n\n<Notice label="Alert">Body text</Notice>\n',
      "utf8",
    );
    await cli.execute(
      new Input.Argv(["build", reportMdx, "-o", reportOut, "--theme", "@plugin/sunset"]),
    );
    const builtHtml = await readFile(reportOut, "utf8");
    expect(builtHtml).toContain(
      '<lr-plugin-notice><aside class="plugin-notice" data-label="Alert">',
    );
    expect(builtHtml).toContain("theme=@plugin/sunset@0.1.0");

    await pluginFiber.dispose();
    expect(report.toPipelineHooks().assetPacks).toEqual([]);
    expect(report.toPipelineHooks().staticComponents).toEqual([]);

    await ctx.fiber.dispose();
  });

  it("supports custom Tier-2 template starter.mdx in init, enforces Tier-3 staticComponent override over Tier-4, and excludes node_modules from plugin file watch", async () => {
    const customTplDir = join(workspace, ".lion-report", "templates", "deck-note");
    await mkdir(customTplDir, { recursive: true });
    await writeFile(
      join(customTplDir, "manifest.json"),
      JSON.stringify({
        schemaVersion: "0.1",
        id: "@local/deck-note",
        kind: "template",
        version: "0.1.0",
        description: "Custom template with starter",
        license: "MIT",
        author: "local",
        engines: { lionReport: ">=0.1.0 <0.2.0", tokenContract: "0.1" },
        defaultToc: false,
      }),
      "utf8",
    );
    await writeFile(
      join(customTplDir, "layout.liquid"),
      '<article class="deck-note"><h1>{{ title }}</h1>{% region content %}</article>\n',
      "utf8",
    );
    await writeFile(join(customTplDir, "style.css"), ".deck-note { padding: 12px; }\n", "utf8");
    await writeFile(
      join(customTplDir, "starter.mdx"),
      '---\ntitle: "Custom Deck Starter"\nlang: en\ntemplate: deck-note\n---\n\nCustom starter body.\n',
      "utf8",
    );

    const capMissing = makeIo(workspace);
    expect(await runCli(["init", "--template", "no-such-tpl"], capMissing.io)).toBe(2);
    expect(capMissing.stderr.join("")).toContain("asset-not-found");

    const capInit = makeIo(workspace);
    expect(await runCli(["init", "--template", "deck-note", "--lang", "zh"], capInit.io)).toBe(0);
    const reportText = await readFile(join(workspace, "report.mdx"), "utf8");
    expect(reportText).toContain("Custom Deck Starter");
    expect(reportText).toContain("lang: zh");

    // Tier-3 staticComponent overriding Tier-4 Badge requires override: true and wins over Tier-4
    const localPlugin = join(workspace, "override-badge.ts");
    const nmPkgDir = join(workspace, "node_modules", "dummy-lr-plugin");
    await mkdir(nmPkgDir, { recursive: true });
    await writeFile(
      join(nmPkgDir, "package.json"),
      JSON.stringify({
        name: "dummy-lr-plugin",
        version: "0.1.0",
        type: "module",
        exports: "./index.js",
      }),
      "utf8",
    );
    await writeFile(join(nmPkgDir, "index.js"), "export default function () {}\n", "utf8");

    await writeFile(
      localPlugin,
      [
        "export default function (ctx, cfg) {",
        "  ctx.report.registerStaticComponent({",
        '    id: "@plugin/custom-badge",',
        '    tagName: "Badge",',
        '    componentKind: "inline",',
        '    description: "Overridden badge",',
        '    slots: "inline-text",',
        '    tokens: ["colors.primary"],',
        "    override: Boolean(cfg?.allowOverride),",
        '    jsonSchema: { type: "object", additionalProperties: false, properties: {} },',
        '    render(_props, slotHtml) { return `<strong class="tier3-badge">${slotHtml}</strong>`; },',
        "  });",
        "}",
      ].join("\n"),
      "utf8",
    );

    await writeFile(
      join(workspace, ".lion-report", "config.json"),
      JSON.stringify({
        schemaVersion: "0.1",
        root: true,
        plugins: [["./override-badge.ts", { allowOverride: false }], "dummy-lr-plugin"],
      }),
      "utf8",
    );
    await writeFile(
      join(workspace, "use-badge.mdx"),
      '---\ntitle: "Badge Test"\n---\n\nHello <Badge>ok</Badge>\n',
      "utf8",
    );

    const capNoOverride = makeIo(workspace);
    expect(await runCli(["check", "use-badge.mdx"], capNoOverride.io)).toBe(1);
    expect(capNoOverride.stderr.join("")).toContain("component-override-forbidden");

    await writeFile(
      join(workspace, ".lion-report", "config.json"),
      JSON.stringify({
        schemaVersion: "0.1",
        root: true,
        plugins: [["./override-badge.ts", { allowOverride: true }], "dummy-lr-plugin"],
      }),
      "utf8",
    );
    const { CordisPluginHost } = await import("../../src/cordis/plugin-host.ts");
    const { loadReportConfig } = await import("../../src/core/config/index.ts");
    const host = new CordisPluginHost({ projectRoot: workspace });
    try {
      await host.syncWithConfig(await loadReportConfig({ projectRoot: workspace }));
      expect(host.getWatchedPluginFiles()).toEqual([localPlugin]);
    } finally {
      await host.dispose();
    }

    const badgeOut = join(workspace, "badge-out.html");
    const capOk = makeIo(workspace);
    expect(await runCli(["build", "use-badge.mdx", "-o", badgeOut], capOk.io)).toBe(0);
    expect(await readFile(badgeOut, "utf8")).toContain('<strong class="tier3-badge">ok</strong>');
  });
});
