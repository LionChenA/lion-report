import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isMainThread } from "node:worker_threads";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runCli } from "../../src/bin/cli.ts";
import { buildReport, checkReport } from "../../src/core/index.ts";
import type { CliJsonEnvelope } from "../../src/core/index.ts";

const SAFE_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const SENTINEL = "<!-- existing-sentinel-report -->";

let workspace: string;
let prevCwd: string;
let prevTmp: string | undefined;
let prevHome: string | undefined;

const cliCap = (
  cwd: string,
): {
  stdout: string[];
  io: {
    cwd: string;
    userConfigDir: string;
    stdout: (c: string) => void;
    stderr: () => void;
  };
} => {
  const stdout: string[] = [];
  return {
    stdout,
    io: {
      cwd,
      userConfigDir: join(cwd, "no-user"),
      stdout: (c) => stdout.push(c),
      stderr: () => undefined,
    },
  };
};

beforeEach(async () => {
  prevCwd = process.cwd();
  prevTmp = process.env["TMPDIR"];
  prevHome = process.env["HOME"];
  workspace = await realpath(await mkdtemp(join(tmpdir(), "lr-e2e-neg-")));
  const isoTmp = join(workspace, "tmp");
  await mkdir(isoTmp, { recursive: true });
  process.env["TMPDIR"] = isoTmp;
  process.env["HOME"] = workspace;
  if (isMainThread) process.chdir(workspace);
});

afterEach(async () => {
  if (isMainThread) process.chdir(prevCwd);
  if (prevTmp === undefined) delete process.env["TMPDIR"];
  else process.env["TMPDIR"] = prevTmp;
  if (prevHome === undefined) delete process.env["HOME"];
  else process.env["HOME"] = prevHome;
  await rm(workspace, { recursive: true, force: true });
});

describe("E2E negative gates and boundary overrides", () => {
  it.each<{
    readonly label: string;
    readonly body: string;
    readonly expectedCode: string;
    readonly preseedOut?: boolean;
    readonly setup?: () => Promise<void>;
  }>([
    {
      label: "unregistered tag",
      body: "<UnknownCard />",
      expectedCode: "unknown-tag",
      preseedOut: true,
    },
    {
      label: "MDX ESM import",
      body: "import x from 'y'\n\n## Body",
      expectedCode: "mdx-esm-forbidden",
    },
    {
      label: "MDX JS expression",
      body: "User: {process.env.USER}",
      expectedCode: "mdx-expression-forbidden",
    },
    {
      label: "client:* directive",
      body: "<Callout client:load>x</Callout>",
      expectedCode: "client-directive-forbidden",
    },
    {
      label: "raw <svg> HTML in body",
      body: "<svg><circle /></svg>",
      expectedCode: "html-tag-forbidden",
    },
    {
      label: "local SVG with <script>",
      body: '<Figure src="./evil.svg" alt="evil" />',
      expectedCode: "unsafe-svg-forbidden",
      setup: () =>
        writeFile(
          join(workspace, "evil.svg"),
          '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
        ),
    },
    {
      label: "remote HTTPS image",
      body: "![x](https://example.com/a.png)",
      expectedCode: "remote-asset-forbidden",
    },
  ])(
    "rejects $label with exit 1, code $expectedCode, and leaves target .html untouched",
    async ({ body, expectedCode, preseedOut, setup }) => {
      if (setup !== undefined) await setup();
      const entryPath = join(workspace, "bad.mdx");
      const outPath = join(workspace, "bad.html");
      await writeFile(entryPath, `---\ntitle: Negative Gate\n---\n\n${body}\n`);
      if (preseedOut === true) await writeFile(outPath, SENTINEL);

      await expect(checkReport({ entryPath, projectRoot: workspace })).rejects.toMatchObject({
        exitCode: 1,
      });

      const cap = cliCap(workspace);
      expect(await runCli(["build", entryPath, "-o", outPath, "--json"], cap.io)).toBe(1);
      const env = JSON.parse(cap.stdout.join("")) as CliJsonEnvelope;
      expect(env.ok).toBe(false);
      expect(env.exitCode).toBe(1);
      expect(env.diagnostics.some((d) => d.code === expectedCode)).toBe(true);

      if (preseedOut === true) expect(await readFile(outPath, "utf8")).toBe(SENTINEL);
      else await expect(stat(outPath)).rejects.toThrow();
    },
  );

  it("enforces maxImageBytes: 64 with asset-size-exceeded and allows maxImageBytes: 0", async () => {
    await writeFile(join(workspace, "dot.png"), SAFE_PNG);
    const entryPath = join(workspace, "img.mdx");
    const outPath = join(workspace, "img.html");
    const strictCfg = join(workspace, "strict.json");
    const unlimitedCfg = join(workspace, "unlimited.json");
    await writeFile(entryPath, "---\ntitle: Image Limit\n---\n\n![dot](./dot.png)\n");
    await writeFile(strictCfg, JSON.stringify({ limits: { maxImageBytes: 64 } }));
    await writeFile(unlimitedCfg, JSON.stringify({ limits: { maxImageBytes: 0 } }));

    const failCap = cliCap(workspace);
    expect(
      await runCli(
        ["build", entryPath, "--config", strictCfg, "-o", outPath, "--json"],
        failCap.io,
      ),
    ).toBe(1);
    expect((JSON.parse(failCap.stdout.join("")) as CliJsonEnvelope).diagnostics[0]?.code).toBe(
      "asset-size-exceeded",
    );
    await expect(stat(outPath)).rejects.toThrow();

    const okCap = cliCap(workspace);
    expect(
      await runCli(
        ["build", entryPath, "--config", unlimitedCfg, "-o", outPath, "--json"],
        okCap.io,
      ),
    ).toBe(0);
    expect(await readFile(outPath, "utf8")).toContain("data:image/png;base64,");
  }, 120_000);

  it("blocks built-in Callout override without override:true and allows it with override:true", async () => {
    const dir = join(workspace, ".lion-report", "components", "Callout");
    await mkdir(dir, { recursive: true });
    await writeFile(
      join(dir, "schema.json"),
      JSON.stringify({
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        additionalProperties: false,
        properties: { title: { type: "string" } },
      }),
    );
    await writeFile(
      join(dir, "template.liquid"),
      '<aside class="lr-callout-override">{% if title %}<b>{{ title }}</b>{% endif %}{% slot %}</aside>\n',
    );
    await writeFile(join(dir, "style.css"), ".lr-callout-override { padding: 0.75rem; }\n");

    const entryPath = join(workspace, "override.mdx");
    const outPath = join(workspace, "override.html");
    await writeFile(
      entryPath,
      '---\ntitle: Override\n---\n\n<Callout title="Custom">Overridden body.</Callout>\n',
    );

    const baseManifest = {
      kind: "component",
      schemaVersion: "0.1",
      id: "@local/callout",
      version: "0.1.0",
      description: "Override Callout fixture",
      license: "MIT",
      author: "local",
      engines: { lionReport: ">=0.1.0 <0.2.0", tokenContract: "0.1" },
      tagName: "Callout",
      componentKind: "block",
      slots: "markdown",
      tokens: ["colors.card"],
    };
    await writeFile(join(dir, "manifest.json"), JSON.stringify(baseManifest));

    await expect(
      buildReport({
        entryPath,
        outputPath: outPath,
        projectRoot: workspace,
      }),
    ).rejects.toMatchObject({ code: "component-override-forbidden", exitCode: 1 });

    const failCap = cliCap(workspace);
    expect(await runCli(["build", entryPath, "-o", outPath, "--json"], failCap.io)).toBe(1);
    expect((JSON.parse(failCap.stdout.join("")) as CliJsonEnvelope).diagnostics[0]?.code).toBe(
      "component-override-forbidden",
    );
    await expect(stat(outPath)).rejects.toThrow();

    await writeFile(
      join(dir, "manifest.json"),
      JSON.stringify({ ...baseManifest, override: true }),
    );
    const okCap = cliCap(workspace);
    expect(await runCli(["build", entryPath, "-o", outPath, "--json"], okCap.io)).toBe(0);
    const html = await readFile(outPath, "utf8");
    expect(html).toContain("<lr-local-callout>");
    expect(html).toContain("lr-callout-override");
    expect(html).toContain("Overridden body.");
  }, 120_000);
});
