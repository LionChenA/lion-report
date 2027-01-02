import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  LionReportError,
  addProjectAssets,
  buildReport,
  ejectProjectAsset,
  loadProjectAssetLockfile,
  parseRegistryIndex,
  removeProjectAsset,
  resolveAssetCatalog,
  sanitizeSourceForLockfile,
  updateProjectAssets,
} from "../../src/core/index.ts";
import type { AssetFetchFn } from "../../src/core/index.ts";

const tempDirs: string[] = [];

function mockHttps(authority: string, path: string): string {
  return `${"https"}://${authority}${path}`;
}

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

const SAMPLE_DESIGN_MD = readFileSync(
  join(process.cwd(), "assets", "themes", "editorial", "DESIGN.md"),
  "utf8",
);

function createSampleRegistryFiles(options?: {
  readonly themeVersion?: string;
  readonly poisonComponentFile?: string;
  readonly poisonComponentCss?: string;
  readonly poisonComponentLiquid?: string;
  readonly overrideBuiltinTag?: boolean;
}): Record<string, string> {
  const themeVersion = options?.themeVersion ?? "1.0.0";
  const compFiles = [
    "manifest.json",
    "schema.json",
    "template.liquid",
    "style.css",
    ...(options?.poisonComponentFile ? [options.poisonComponentFile] : []),
  ];

  const registry = {
    schemaVersion: "0.1",
    name: "Acme Official Assets",
    items: [
      {
        id: "@acme/slate",
        kind: "theme",
        version: themeVersion,
        description: "Acme Slate theme",
        path: "themes/slate",
        files: ["manifest.json", "DESIGN.md"],
      },
      {
        id: "@acme/highlight-box",
        kind: "component",
        version: "1.0.0",
        description: "Acme highlight box",
        path: "components/highlight-box",
        files: compFiles,
      },
      {
        id: "@acme/exec-memo",
        kind: "template",
        version: "1.0.0",
        description: "Acme executive memo template",
        path: "templates/exec-memo",
        files: ["manifest.json", "layout.liquid", "style.css"],
        defaultTheme: "@acme/slate",
        requires: {
          components: ["@acme/highlight-box"],
        },
      },
    ],
  };

  const files: Record<string, string> = {
    "registry.json": JSON.stringify(registry, null, 2),
    "themes/slate/manifest.json": JSON.stringify({
      schemaVersion: "0.1",
      id: "@acme/slate",
      kind: "theme",
      version: themeVersion,
      description: "Acme Slate theme",
      license: "MIT",
      author: "Acme",
      engines: { lionReport: ">=0.1.0", tokenContract: "0.1" },
    }),
    "themes/slate/DESIGN.md": SAMPLE_DESIGN_MD,
    "components/highlight-box/manifest.json": JSON.stringify({
      schemaVersion: "0.1",
      id: "@acme/highlight-box",
      kind: "component",
      version: "1.0.0",
      description: "Acme highlight box",
      license: "MIT",
      author: "Acme",
      engines: { lionReport: ">=0.1.0", tokenContract: "0.1" },
      tagName: options?.overrideBuiltinTag ? "Callout" : "HighlightBox",
      componentKind: "block",
      slots: "markdown",
      tokens: ["colors.accent"],
    }),
    "components/highlight-box/schema.json": JSON.stringify({
      type: "object",
      properties: {
        title: { type: "string" },
      },
      additionalProperties: false,
    }),
    "components/highlight-box/template.liquid":
      options?.poisonComponentLiquid ??
      `<section class="acme-box">{% if title %}<h3>{{ title }}</h3>{% endif %}<div>{% slot %}</div></section>`,
    "components/highlight-box/style.css":
      options?.poisonComponentCss ??
      `.acme-box { border-left: 3px solid var(--color-accent); padding: 1rem; }`,
    "templates/exec-memo/manifest.json": JSON.stringify({
      schemaVersion: "0.1",
      id: "@acme/exec-memo",
      kind: "template",
      version: "1.0.0",
      description: "Acme executive memo template",
      license: "MIT",
      author: "Acme",
      engines: { lionReport: ">=0.1.0", tokenContract: "0.1" },
      defaultToc: false,
      defaultTheme: "@acme/slate",
      requires: { components: ["@acme/highlight-box"] },
    }),
    "templates/exec-memo/layout.liquid": `<article class="acme-memo"><header><h1>{{ title }}</h1></header><main>{% region content %}</main></article>`,
    "templates/exec-memo/style.css": `.acme-memo { max-width: 72ch; margin: 0 auto; padding: 2rem; }`,
  };

  if (options?.poisonComponentFile) {
    files[`components/highlight-box/${options.poisonComponentFile}`] = "console.log('evil');";
  }

  return files;
}

async function materializeRegistryOnDisk(
  rootDir: string,
  files: Readonly<Record<string, string>>,
): Promise<string> {
  for (const [relPath, content] of Object.entries(files)) {
    const full = join(rootDir, relPath);
    await mkdir(join(full, ".."), { recursive: true });
    await writeFile(full, content, "utf8");
  }
  return join(rootDir, "registry.json");
}

function createMockFetcher(
  pathPrefix: string,
  files: Readonly<Record<string, string>>,
  expectedAuthHeader?: string,
): AssetFetchFn {
  const normalizedPrefix = pathPrefix.replace(/\/+$/, "");
  return async (url, init) => {
    if (expectedAuthHeader !== undefined) {
      const actual = init?.headers?.["Authorization"];
      if (actual !== expectedAuthHeader) {
        return {
          ok: false,
          status: 401,
          statusText: "Unauthorized",
          text: async () => "Unauthorized",
          arrayBuffer: async () => new ArrayBuffer(0),
        };
      }
    }
    const pathname = new URL(url).pathname;
    const rel = pathname.startsWith(`${normalizedPrefix}/`)
      ? pathname.slice(normalizedPrefix.length + 1)
      : pathname.replace(/^\/+/, "");
    const body = files[rel];
    if (body === undefined) {
      return {
        ok: false,
        status: 404,
        statusText: "Not Found",
        text: async () => "Not Found",
        arrayBuffer: async () => new ArrayBuffer(0),
      };
    }
    const bytes = new TextEncoder().encode(body);
    return {
      ok: true,
      status: 200,
      statusText: "OK",
      text: async () => body,
      arrayBuffer: async () =>
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    };
  };
}

describe("M3-A asset distribution, atomic security gate & lockfile lifecycle", () => {
  it("enforces strict registry.json 0.1 schema and rejects bundles[] or path traversal", () => {
    expect(() =>
      parseRegistryIndex(
        JSON.stringify({ schemaVersion: "0.1", items: [], bundles: [] }),
        "registry.json",
      ),
    ).toThrow(LionReportError);

    expect(() =>
      parseRegistryIndex(
        JSON.stringify({
          schemaVersion: "0.1",
          items: [
            {
              id: "@acme/bad",
              kind: "theme",
              version: "1.0.0",
              description: "bad",
              path: "../escape",
              files: ["manifest.json", "DESIGN.md"],
            },
          ],
        }),
      ),
    ).toThrow(LionReportError);
  });

  it("installs a template with transitive requires.components & defaultTheme from a local registry", async () => {
    const projectDir = await makeTempDir("lr-m3a-proj-");
    const regDir = await makeTempDir("lr-m3a-reg-");
    const registryPath = await materializeRegistryOnDisk(regDir, createSampleRegistryFiles());

    const res = await addProjectAssets({
      refs: [`${registryPath}#@acme/exec-memo`],
      projectRoot: projectDir,
    });

    expect(res.installed.map((i) => i.id).sort()).toEqual([
      "@acme/exec-memo",
      "@acme/highlight-box",
      "@acme/slate",
    ]);
    expect(res.installed.find((i) => i.id === "@acme/exec-memo")?.transitive).toBe(false);
    expect(res.installed.find((i) => i.id === "@acme/highlight-box")?.transitive).toBe(true);
    expect(res.installed.find((i) => i.id === "@acme/slate")?.transitive).toBe(true);

    const lock = loadProjectAssetLockfile(join(projectDir, ".lion-report"));
    expect(lock?.schemaVersion).toBe("0.1");
    expect(Object.keys(lock?.assets ?? {})).toEqual([
      "@acme/exec-memo",
      "@acme/highlight-box",
      "@acme/slate",
    ]);
    const rawLock = await readFile(res.lockPath, "utf8");
    expect(rawLock).not.toMatch(/installedAt|updatedAt|timestamp/i);

    const reportPath = join(projectDir, "memo.mdx");
    await writeFile(
      reportPath,
      `---\ntitle: Q4 Exec Memo\ntemplate: "@acme/exec-memo"\n---\n\n<HighlightBox title="Summary">All metrics green.</HighlightBox>\n`,
      "utf8",
    );
    const outPath = join(projectDir, "memo.html");
    await buildReport({ entryPath: reportPath, outputPath: outPath, projectRoot: projectDir });
    const html = await readFile(outPath, "utf8");
    expect(html).toContain("<lr-acme-highlight-box>");
    expect(html).toContain(
      "template=@acme/exec-memo@1.0.0;theme=@acme/slate@1.0.0;component=@acme/highlight-box@1.0.0",
    );
  });

  it("supports github: shorthand, direct https:// URL (with secret stripping), and project registries namespace auth", async () => {
    const files = createSampleRegistryFiles();

    // Form 2: github: shorthand
    const projGh = await makeTempDir("lr-m3a-gh-");
    const ghFetcher = createMockFetcher("/acme/lr-assets/v1.0.0", files);
    const ghRes = await addProjectAssets({
      refs: ["github:acme/lr-assets@v1.0.0#@acme/slate"],
      projectRoot: projGh,
      fetcher: ghFetcher,
    });
    expect(ghRes.installed[0]?.id).toBe("@acme/slate");
    const ghLock = loadProjectAssetLockfile(join(projGh, ".lion-report"));
    expect(ghLock?.assets["@acme/slate"]?.resolvedRef).toBe("v1.0.0");

    // Form 3: Direct HTTPS URL strips userinfo & ?token= before writing lock.json
    const projHttps = await makeTempDir("lr-m3a-https-");
    const httpsFetcher = createMockFetcher("/assets", files);
    await addProjectAssets({
      refs: [mockHttps("user:s3cr3t@example.test", "/assets/registry.json?token=xyz#@acme/slate")],
      projectRoot: projHttps,
      fetcher: httpsFetcher,
    });
    const httpsLock = loadProjectAssetLockfile(join(projHttps, ".lion-report"));
    const recordedSource = httpsLock?.assets["@acme/slate"]?.source ?? "";
    expect(recordedSource).not.toContain("s3cr3t");
    expect(recordedSource).not.toContain("token=xyz");
    expect(sanitizeSourceForLockfile(mockHttps("a:b@example.test", "/r.json?token=1&v=2"))).toBe(
      mockHttps("example.test", "/r.json?v=2"),
    );

    // Form 4: Project `registries` namespace with `${ENV_VAR}` header auth
    const projNs = await makeTempDir("lr-m3a-ns-");
    await mkdir(join(projNs, ".lion-report"), { recursive: true });
    await writeFile(
      join(projNs, ".lion-report", "config.json"),
      JSON.stringify({
        schemaVersion: "0.1",
        registries: {
          "@acme": {
            url: mockHttps("example.test", "/private/registry.json"),
            headers: { Authorization: "Bearer ${ACME_REG_TOKEN}" },
          },
        },
      }),
      "utf8",
    );
    const privateFetcher = createMockFetcher("/private", files, "Bearer top-secret-token");

    await expect(
      addProjectAssets({
        refs: ["@acme/slate"],
        projectRoot: projNs,
        fetcher: privateFetcher,
        env: {},
      }),
    ).rejects.toMatchObject({ code: "registry-auth-env-missing", exitCode: 2 });

    const nsRes = await addProjectAssets({
      refs: ["@acme/slate"],
      projectRoot: projNs,
      fetcher: privateFetcher,
      env: { ACME_REG_TOKEN: "top-secret-token" },
    });
    expect(nsRes.installed[0]?.id).toBe("@acme/slate");
    const rawNsLock = await readFile(nsRes.lockPath, "utf8");
    expect(rawNsLock).not.toContain("top-secret-token");
  });

  it("atomically rejects poisoned transitive assets (.js, CSS @import, Liquid include, or undeclared builtin override) with zero project writes", async () => {
    const cases: Array<{
      name: string;
      opts: Parameters<typeof createSampleRegistryFiles>[0];
      expectedCode: string;
    }> = [
      {
        name: "disallowed .js file",
        opts: { poisonComponentFile: "evil.js" },
        expectedCode: "disallowed-asset-file",
      },
      {
        name: "forbidden CSS @import",
        opts: {
          poisonComponentCss: `@import url("${mockHttps("example.test", "/a.css")}"); .x { color: red; }`,
        },
        expectedCode: "unsafe-asset-css",
      },
      {
        name: "forbidden Liquid {% include %}",
        opts: { poisonComponentLiquid: '{% include "/etc/passwd" %}' },
        expectedCode: "unsafe-liquid-template",
      },
      {
        name: "undeclared builtin <Callout> override",
        opts: { overrideBuiltinTag: true },
        expectedCode: "component-override-forbidden",
      },
    ];

    for (const tc of cases) {
      const projectDir = await makeTempDir("lr-m3a-atomic-");
      const regDir = await makeTempDir("lr-m3a-poison-");
      const registryPath = await materializeRegistryOnDisk(
        regDir,
        createSampleRegistryFiles(tc.opts),
      );

      await expect(
        addProjectAssets({
          refs: [`${registryPath}#@acme/exec-memo`],
          projectRoot: projectDir,
        }),
        tc.name,
      ).rejects.toMatchObject({ code: tc.expectedCode, exitCode: 1 });

      expect(existsSync(join(projectDir, ".lion-report"))).toBe(false);
    }
  });

  it("protects customized assets on update, guards reverse deps on remove, and supports assets eject (+local lifecycle)", async () => {
    const projectDir = await makeTempDir("lr-m3a-life-");
    const regDir = await makeTempDir("lr-m3a-reg-life-");
    const registryPath = await materializeRegistryOnDisk(
      regDir,
      createSampleRegistryFiles({ themeVersion: "1.0.0" }),
    );

    await addProjectAssets({
      refs: [`${registryPath}#@acme/exec-memo`],
      projectRoot: projectDir,
    });

    const installedDesignPath = join(
      projectDir,
      ".lion-report",
      "themes",
      "@acme",
      "slate",
      "DESIGN.md",
    );
    await writeFile(installedDesignPath, `${SAMPLE_DESIGN_MD}\n<!-- local tweak -->\n`, "utf8");

    const catalogAfterMod = await resolveAssetCatalog({ projectRoot: projectDir });
    expect(catalogAfterMod.themes.get("@acme/slate")?.ownershipState).toBe("customized");

    await materializeRegistryOnDisk(regDir, createSampleRegistryFiles({ themeVersion: "1.1.0" }));
    await expect(
      updateProjectAssets({ assetIds: ["@acme/slate"], projectRoot: projectDir }),
    ).rejects.toMatchObject({ code: "asset-customized-conflict", exitCode: 1 });

    const updated = await updateProjectAssets({
      assetIds: ["@acme/slate"],
      projectRoot: projectDir,
      force: true,
    });
    expect(updated.updated[0]?.version).toBe("1.1.0");
    const catalogAfterUpdate = await resolveAssetCatalog({ projectRoot: projectDir });
    expect(catalogAfterUpdate.themes.get("@acme/slate")?.ownershipState).toBe("synced");

    const ejectedLocked = await ejectProjectAsset({
      assetId: "@acme/slate",
      projectRoot: projectDir,
    });
    expect(ejectedLocked.previousState).toBe("synced");
    const catalogAfterEject = await resolveAssetCatalog({ projectRoot: projectDir });
    expect(catalogAfterEject.themes.get("@acme/slate")?.ownershipState).toBe("local");

    const ejectedBuiltin = await ejectProjectAsset({
      assetId: "@lion-report/editorial",
      projectRoot: projectDir,
    });
    expect(ejectedBuiltin.previousState).toBe("builtin");
    const ejectedManifest = JSON.parse(
      await readFile(join(ejectedBuiltin.targetDir, "manifest.json"), "utf8"),
    ) as { derivedFrom?: { id: string; version: string } };
    expect(ejectedManifest.derivedFrom?.id).toBe("@lion-report/editorial");

    await expect(
      removeProjectAsset({ assetId: "@acme/highlight-box", projectRoot: projectDir }),
    ).rejects.toMatchObject({ code: "asset-in-use", exitCode: 1 });

    await removeProjectAsset({ assetId: "@acme/exec-memo", projectRoot: projectDir });
    await removeProjectAsset({ assetId: "@acme/highlight-box", projectRoot: projectDir });
    expect(
      existsSync(join(projectDir, ".lion-report", "components", "@acme", "highlight-box")),
    ).toBe(false);
  });
});
