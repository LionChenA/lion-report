import { mkdir, mkdtemp, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isMainThread } from "node:worker_threads";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runCli } from "../../src/bin/cli.ts";
import type { CliJsonEnvelope } from "../../src/core/index.ts";

let workspace: string;
let prevCwd: string;
let prevTmp: string | undefined;

function makeIo(cwd: string): {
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
      userConfigDir: join(cwd, "no-user"),
      stdout: (chunk) => stdout.push(chunk),
      stderr: (chunk) => stderr.push(chunk),
    },
  };
}

beforeEach(async () => {
  prevCwd = process.cwd();
  prevTmp = process.env["TMPDIR"];
  workspace = await realpath(await mkdtemp(join(tmpdir(), "lr-cli-err-test-")));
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

describe("lion-report CLI error tiers, guard failure, and dev lifecycle", () => {
  it.each<{ label: string; argv: readonly string[]; code: number; needle: string }>([
    { label: "missing entry arg -> 2", argv: ["check"], code: 2, needle: "cli-syntax-error" },
    { label: "unknown command -> 2", argv: ["nope"], code: 2, needle: "cli-syntax-error" },
    {
      label: "unknown option -> 2",
      argv: ["catalog", "--bogus"],
      code: 2,
      needle: "cli-syntax-error",
    },
    {
      label: "conflicting build toc flags -> 2",
      argv: ["build", "report.mdx", "--toc", "--no-toc"],
      code: 2,
      needle: "conflicting-options",
    },
    {
      label: "invalid assets kind -> 2",
      argv: ["assets", "widgets"],
      code: 2,
      needle: "invalid-asset-kind",
    },
    {
      label: "missing file -> 2",
      argv: ["check", "missing.mdx"],
      code: 2,
      needle: "input-not-found",
    },
    {
      label: "-o - -> 2",
      argv: ["build", "report.mdx", "-o", "-"],
      code: 2,
      needle: "invalid-output-path",
    },
  ])("maps CLI usage error ($label)", async ({ argv, code, needle }) => {
    await writeFile(join(workspace, "report.mdx"), "---\ntitle: ok\n---\n\n## Hi\n");
    const cap = makeIo(workspace);
    expect(await runCli([...argv, "--json"], cap.io)).toBe(code);
    const env = JSON.parse(cap.stdout.join("")) as CliJsonEnvelope;
    expect(env.ok).toBe(false);
    expect(env.exitCode).toBe(code);
    expect(env.diagnostics[0]?.code).toBe(needle);
  });

  it("rejects mutually exclusive catalog --prompt and --json-schema with exit 2", async () => {
    const cap = makeIo(workspace);
    expect(await runCli(["catalog", "--prompt", "--json-schema"], cap.io)).toBe(2);
    expect(cap.stderr.join("")).toContain("[FAIL] conflicting-options");
  });

  it("returns exit 1 on Safe MDX failure, caps errors at 2048B without -v, and returns 3 on EISDIR across check and dev", async () => {
    const tags = Array.from({ length: 28 }, (_, i) => `<UnknownTag${i} />`).join("\n\n");
    await writeFile(join(workspace, "many-errors.mdx"), `---\ntitle: "Many"\n---\n\n${tags}\n`);

    const quiet = makeIo(workspace);
    expect(await runCli(["check", "many-errors.mdx"], quiet.io)).toBe(1);
    const stderrQuiet = quiet.stderr.join("");
    expect(Buffer.byteLength(stderrQuiet, "utf8")).toBeLessThanOrEqual(2048);
    expect(stderrQuiet).toContain("pass -v for full output");

    const loud = makeIo(workspace);
    expect(await runCli(["check", "many-errors.mdx", "-v"], loud.io)).toBe(1);
    expect(Buffer.byteLength(loud.stderr.join(""), "utf8")).toBeGreaterThan(2048);

    const dirAsFile = join(workspace, "subdir");
    await mkdir(dirAsFile);
    const ioErr = makeIo(workspace);
    expect(await runCli(["check", dirAsFile, "--json"], ioErr.io)).toBe(3);
    const env = JSON.parse(ioErr.stdout.join("")) as CliJsonEnvelope;
    expect(env.exitCode).toBe(3);
    expect(env.diagnostics[0]?.code).toBe("input-unreadable");

    const devDirErr = makeIo(workspace);
    expect(await runCli(["dev", dirAsFile], devDirErr.io)).toBe(3);
    expect(devDirErr.stderr.join("")).toContain("input-unreadable");
  });

  it("returns exit 1 when Single-File Guard rejects a leaky template and writes --keep-failed", async () => {
    const tplDir = join(workspace, ".lion-report", "templates", "leaky");
    await mkdir(tplDir, { recursive: true });
    await writeFile(
      join(tplDir, "manifest.json"),
      JSON.stringify({
        kind: "template",
        schemaVersion: "0.1",
        id: "@local/leaky",
        version: "0.1.0",
        description: "leaky template fixture",
        license: "MIT",
        author: "local",
        engines: { lionReport: ">=0.1.0 <0.2.0", tokenContract: "0.1" },
        defaultToc: false,
      }),
    );
    await writeFile(
      join(tplDir, "layout.liquid"),
      '<article class="lr-leaky"><iframe src="about:blank"></iframe>{% region content %}</article>\n',
    );
    await writeFile(join(tplDir, "style.css"), ".lr-leaky { display: block; }\n");
    await writeFile(join(workspace, "doc.mdx"), "---\ntitle: Guard Test\n---\n\n## Section\n");

    const outHtml = join(workspace, "should-not-exist.html");
    const keepFailed = join(workspace, "failed", "rejected.html");
    const cap = makeIo(workspace);
    const code = await runCli(
      [
        "build",
        "doc.mdx",
        "--template",
        "leaky",
        "-o",
        outHtml,
        "--keep-failed",
        keepFailed,
        "--json",
      ],
      cap.io,
    );
    const env = JSON.parse(cap.stdout.join("")) as CliJsonEnvelope;
    expect(code, env.summary).toBe(1);
    expect(env.diagnostics[0]?.code).toBe("single-file-guard-failed");
    await expect(stat(outHtml)).rejects.toThrow();
    expect((await stat(keepFailed)).isFile()).toBe(true);
  }, 120_000);

  it("serves dev command and stops cleanly on AbortSignal", async () => {
    const controller = new AbortController();
    const stdout: string[] = [];
    const {
      promise: readyUrl,
      resolve: resolveUrl,
      reject: rejectUrl,
    } = Promise.withResolvers<string>();
    const timer = setTimeout(() => rejectUrl(new Error("Timed out waiting for dev URL")), 30_000);
    const devPromise = runCli(["dev", "--port", "0"], {
      cwd: workspace,
      userConfigDir: join(workspace, "no-user"),
      signal: controller.signal,
      stdout: (chunk) => {
        stdout.push(chunk);
        const match = /http:\/\/127\.0\.0\.1:\d+\//.exec(stdout.join(""));
        if (match !== null) {
          clearTimeout(timer);
          resolveUrl(match[0]);
        }
      },
      stderr: () => undefined,
    });
    const url = await readyUrl;
    const page = await fetch(url);
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain('data-lang-pane="zh"');
    expect(html).not.toContain("<iframe");
    const removedPg = await fetch(`${url}__playground`);
    expect(removedPg.status).toBe(404);
    controller.abort();
    expect(await devPromise).toBe(0);
    await expect(fetch(url)).rejects.toThrow();
  }, 120_000);
});
