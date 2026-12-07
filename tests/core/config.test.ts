import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { loadReportConfig } from "../../src/core/config/loader.ts";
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
  it("fills every S-02 default", () => {
    expect(ReportConfigSchema.parse({})).toEqual(DEFAULT_REPORT_CONFIG);
  });

  it("rejects unknown keys, bad lang, negative limits, and bad types", () => {
    expect(() => ReportConfigSchema.parse({ rogue: true })).toThrow();
    expect(() => ReportConfigSchema.parse({ defaults: { lang: "fr" } })).toThrow();
    expect(() => ReportConfigSchema.parse({ limits: { maxImageBytes: -1 } })).toThrow();
    expect(() => ReportConfigSchema.parse({ limits: { maxTotalImageBytes: 1.5 } })).toThrow();
    expect(() => ReportConfigSchema.parse({ defaults: { toc: "yes" } })).toThrow();
    expect(() => ReportConfigSchema.parse({ print: { bilingualMode: "all" } })).toThrow();
  });

  it("accepts 0 image limits as unlimited", () => {
    const parsed = ReportConfigSchema.parse({
      limits: { maxImageBytes: 0, maxTotalImageBytes: 0 },
    });
    expect(parsed.limits).toEqual({ maxImageBytes: 0, maxTotalImageBytes: 0 });
  });
});

describe("loadReportConfig", () => {
  it("returns built-in defaults when no layer exists", async () => {
    const config = await loadReportConfig({
      userConfigDir: root,
      projectRoot: join(root, "absent-project"),
    });
    expect(config).toEqual(DEFAULT_REPORT_CONFIG);
  });

  it("merges 4 levels with distinct per-tier values", async () => {
    const userDir = join(root, "user");
    const projectRoot = join(root, "project");
    await writeJson(join(userDir, "config.json"), {
      defaults: { lang: "en" },
      print: { forceLight: false },
    });
    await writeJson(join(projectRoot, ".lion-report", "config.json"), {
      defaults: { theme: "technical" },
      limits: { maxImageBytes: 200 },
    });
    const config = await loadReportConfig({
      userConfigDir: userDir,
      projectRoot,
      cliOverrides: { defaults: { lang: "zh" }, themeToggle: false },
    });
    expect(config).toEqual({
      defaults: { lang: "zh", template: "brief", theme: "technical" },
      limits: { maxImageBytes: 200, maxTotalImageBytes: 10_485_760 },
      themeToggle: false,
      print: { bilingualMode: "active", expandDetails: true, forceLight: false },
    });
  });

  it("explicitConfigPath replaces the discovered file layers", async () => {
    const explicit = join(root, "explicit.json");
    await writeFile(
      explicit,
      JSON.stringify({ defaults: { theme: "technical" }, limits: { maxTotalImageBytes: 5 } }),
    );
    const config = await loadReportConfig({
      explicitConfigPath: explicit,
      userConfigDir: root,
      projectRoot: root,
    });
    expect(config.defaults.theme).toBe("technical");
    expect(config.limits.maxTotalImageBytes).toBe(5);
    expect(config.defaults.lang).toBe("zh");
  });

  it("fails config-invalid (exit 2) on a missing explicit path", async () => {
    await expectLionError(
      () => loadReportConfig({ explicitConfigPath: join(root, "missing.json") }),
      "config-invalid",
      2,
    );
  });

  it("fails config-invalid on malformed JSON", async () => {
    const bad = join(root, "bad.json");
    await writeFile(bad, "{ not json ]");
    await expectLionError(() => loadReportConfig({ explicitConfigPath: bad }), "config-invalid", 2);
  });

  it("rejects unknown keys and bad values in file layers", async () => {
    const userDir = join(root, "user");
    const projectRoot = join(root, "p");
    await writeJson(join(userDir, "config.json"), { defaults: { rogue: 1 } });
    await expectLionError(
      () => loadReportConfig({ userConfigDir: userDir, projectRoot }),
      "config-invalid",
      2,
    );
    await writeJson(join(userDir, "config.json"), { defaults: { lang: "fr" } });
    await expectLionError(
      () => loadReportConfig({ userConfigDir: userDir, projectRoot }),
      "config-invalid",
      2,
    );
  });
});
