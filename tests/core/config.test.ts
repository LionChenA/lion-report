import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  loadReportConfig,
  loadReportConfigWithMeta,
  loadUserCliPrefs,
} from "../../src/core/config/loader.ts";
import { DEFAULT_REPORT_CONFIG, ReportConfigSchema } from "../../src/core/config/schema.ts";
import { LionReportError } from "../../src/core/errors.ts";
import type { ExitCode } from "../../src/core/types.ts";

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "lr-config-"));
});

async function writeJson(filePath: string, body: unknown): Promise<void> {
  await mkdir(join(filePath, ".."), { recursive: true });
  await writeFile(filePath, JSON.stringify(body));
}

async function expectLionError(
  run: () => Promise<unknown> | unknown,
  code: string,
  exitCode: ExitCode,
): Promise<void> {
  try {
    await run();
  } catch (error) {
    if (!(error instanceof LionReportError)) throw error;
    expect(error.code).toBe(code);
    expect(error.exitCode).toBe(exitCode);
    return;
  }
  expect.fail(`expected LionReportError ${code}`);
}

describe("ReportConfigSchema", () => {
  it("fills every hermetic M2 default with lang=en, shiki=true, katex=htmlAndMathml", () => {
    expect(ReportConfigSchema.parse({})).toEqual(DEFAULT_REPORT_CONFIG);
    expect(DEFAULT_REPORT_CONFIG.defaults.lang).toBe("en");
    expect(DEFAULT_REPORT_CONFIG.features).toEqual({
      shiki: true,
      katex: "htmlAndMathml",
    });
  });

  it("accepts arbitrary BCP-47 lang, @scope/name refs, features, plugins, and registries", () => {
    const parsed = ReportConfigSchema.parse({
      schemaVersion: "0.1",
      root: true,
      engines: { lionReport: ">=0.1.0 <0.2.0" },
      defaults: { lang: "zh-cn", template: "@acme/brief", theme: "@acme/paper" },
      features: { shiki: false, katex: "mathml" },
      plugins: ["./plugins/custom.mjs", ["@lion-report/plugin-shiki-full", { themes: [] }]],
      registries: { "@acme": "https://reports.acme.internal/r/{name}.json" },
    });
    expect(parsed.defaults.lang).toBe("zh-CN");
    expect(parsed.features).toEqual({ shiki: false, katex: "mathml" });
    expect(parsed.plugins).toHaveLength(2);
  });

  it("rejects unknown keys, invalid BCP-47 lang, negative limits, and bad types", () => {
    expect(() => ReportConfigSchema.parse({ rogue: true })).toThrow();
    expect(() => ReportConfigSchema.parse({ defaults: { lang: "en_US" } })).toThrow();
    expect(() => ReportConfigSchema.parse({ limits: { maxImageBytes: -1 } })).toThrow();
    expect(() => ReportConfigSchema.parse({ limits: { maxTotalImageBytes: 1.5 } })).toThrow();
    expect(() => ReportConfigSchema.parse({ defaults: { toc: "yes" } })).toThrow();
    expect(() => ReportConfigSchema.parse({ print: { bilingualMode: "all" } })).toThrow();
    expect(() => ReportConfigSchema.parse({ features: { katex: "svg" } })).toThrow();
  });

  it("accepts 0 image limits as unlimited", () => {
    const parsed = ReportConfigSchema.parse({
      limits: { maxImageBytes: 0, maxTotalImageBytes: 0 },
    });
    expect(parsed.limits).toEqual({ maxImageBytes: 0, maxTotalImageBytes: 0 });
  });
});

describe("hermetic loadReportConfig & implicit root:true boundary", () => {
  it("returns built-in defaults when no project layer exists", async () => {
    const config = await loadReportConfig({
      projectRoot: join(root, "absent-project"),
    });
    expect(config).toEqual(DEFAULT_REPORT_CONFIG);
  });

  it("stops upward discovery at nearest .lion-report/config.json (implicit root:true) unless root:false", async () => {
    const outer = join(root, "monorepo");
    const innerStopped = join(outer, "packages", "stopped");
    const innerInherited = join(outer, "packages", "inherited");

    await writeJson(join(outer, ".lion-report", "config.json"), {
      defaults: { theme: "technical", lang: "ja" },
      print: { forceLight: false },
    });
    await writeJson(join(innerStopped, ".lion-report", "config.json"), {
      limits: { maxImageBytes: 512 },
    });
    await writeJson(join(innerInherited, ".lion-report", "config.json"), {
      root: false,
      limits: { maxImageBytes: 1024 },
    });

    const stopped = await loadReportConfig({ projectRoot: innerStopped });
    expect(stopped.defaults.theme).toBe("editorial");
    expect(stopped.defaults.lang).toBe("en");
    expect(stopped.print.forceLight).toBe(true);
    expect(stopped.limits.maxImageBytes).toBe(512);
    expect(Boolean(stopped.explicitThemeConfigured)).toBe(false);

    const inherited = await loadReportConfig({ projectRoot: innerInherited });
    expect(inherited.defaults.theme).toBe("technical");
    expect(inherited.defaults.lang).toBe("ja");
    expect(inherited.print.forceLight).toBe(false);
    expect(inherited.limits.maxImageBytes).toBe(1024);
    expect(inherited.explicitThemeConfigured).toBe(true);
  });

  it("checks engines.lionReport semver and supports ignoreEngines warning downgrade", async () => {
    const projectRoot = join(root, "future-engine");
    await writeJson(join(projectRoot, ".lion-report", "config.json"), {
      engines: { lionReport: ">=9.0.0" },
    });

    await expectLionError(() => loadReportConfig({ projectRoot }), "engine-version-mismatch", 2);

    const downgraded = await loadReportConfigWithMeta({
      projectRoot,
      ignoreEngines: true,
    });
    expect(downgraded.warnings.map((w) => w.code)).toEqual(["engine-version-mismatch"]);
  });

  it("isolates loadUserCliPrefs to non-output CLI/dev/init keys and rejects build keys in ~/.config", async () => {
    const userDir = join(root, "user-prefs");
    await writeJson(join(userDir, "config.json"), {
      uiLang: "zh-cn",
      dev: { port: 4321, open: true },
      init: { lang: "zh", template: "research", theme: "technical" },
    });
    const prefs = await loadUserCliPrefs(userDir);
    expect(prefs.uiLang).toBe("zh-CN");
    expect(prefs.init?.template).toBe("research");

    await writeJson(join(userDir, "config.json"), {
      defaults: { theme: "technical" },
    });
    await expectLionError(() => loadUserCliPrefs(userDir), "config-invalid", 2);
  });

  it("fails config-invalid / lang-invalid (exit 2) on missing explicit path, malformed JSON, or invalid BCP-47", async () => {
    await expectLionError(
      () => loadReportConfig({ explicitConfigPath: join(root, "missing.json") }),
      "config-invalid",
      2,
    );

    const bad = join(root, "bad.json");
    await writeFile(bad, "{ not json ]");
    await expectLionError(() => loadReportConfig({ explicitConfigPath: bad }), "config-invalid", 2);

    const badLang = join(root, "bad-lang.json");
    await writeJson(badLang, { defaults: { lang: "en_US" } });
    await expectLionError(
      () => loadReportConfig({ explicitConfigPath: badLang }),
      "lang-invalid",
      2,
    );
  });
});
