import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { computeAssetDirectoryHash } from "../../src/core/assets/lock-state.ts";
import { AssetManifestSchema, parseAssetManifest } from "../../src/core/assets/manifest.ts";
import {
  lookupAssetByRef,
  resolveAssetCatalog,
  verifyTemplateRequiredComponents,
} from "../../src/core/assets/resolver.ts";
import { LionReportError } from "../../src/core/errors.ts";
import type { ExitCode } from "../../src/core/types.ts";

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "lr-assets-"));
});

const ENGINES = { lionReport: ">=0.1.0 <0.2.0", tokenContract: "0.1" } as const;

function themeManifest(id: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: "0.1",
    id,
    kind: "theme",
    version: "0.1.0",
    description: "Theme fixture",
    license: "MIT",
    author: "test",
    engines: ENGINES,
    ...extra,
  };
}

function templateManifest(
  id: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    schemaVersion: "0.1",
    id,
    kind: "template",
    version: "0.1.0",
    description: "Template fixture",
    license: "MIT",
    author: "test",
    engines: ENGINES,
    defaultToc: true,
    ...extra,
  };
}

function componentManifest(
  id: string,
  tagName: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    schemaVersion: "0.1",
    id,
    kind: "component",
    tagName,
    version: "0.1.0",
    description: "Component fixture",
    license: "MIT",
    author: "test",
    engines: ENGINES,
    componentKind: "block",
    slots: "markdown",
    tokens: ["colors.card"],
    ...extra,
  };
}

async function writeThemeDir(
  dir: string,
  id: string,
  extra: Record<string, unknown> = {},
): Promise<void> {
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "manifest.json"), JSON.stringify(themeManifest(id, extra)));
  await writeFile(join(dir, "DESIGN.md"), "---\nname: Test\n---\n");
}

async function writeTemplateDir(
  dir: string,
  id: string,
  extra: Record<string, unknown> = {},
): Promise<void> {
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "manifest.json"), JSON.stringify(templateManifest(id, extra)));
  await writeFile(join(dir, "layout.liquid"), "<main>{% region content %}</main>\n");
  await writeFile(join(dir, "style.css"), ".tpl { color: var(--color-foreground); }\n");
}

async function writeComponentDir(
  dir: string,
  id: string,
  tagName: string,
  extra: Record<string, unknown> = {},
): Promise<void> {
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, "manifest.json"),
    JSON.stringify(componentManifest(id, tagName, extra)),
  );
  await writeFile(
    join(dir, "schema.json"),
    JSON.stringify({
      $schema: "https://json-schema.org/draft/2020-12/schema",
      type: "object",
      properties: {},
      additionalProperties: false,
    }),
  );
  await writeFile(join(dir, "template.liquid"), "<div>{% slot %}</div>\n");
}

async function expectAssetError(
  run: () => Promise<unknown> | unknown,
  code: string,
  exitCode: ExitCode = 1,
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

describe("manifest 0.1 schema", () => {
  it("accepts valid theme, template, and component manifests", () => {
    expect(AssetManifestSchema.safeParse(themeManifest("@lion-report/editorial")).success).toBe(
      true,
    );
    expect(AssetManifestSchema.safeParse(templateManifest("@lion-report/brief")).success).toBe(
      true,
    );
    expect(
      AssetManifestSchema.safeParse(componentManifest("@acme/stat-card", "StatCard")).success,
    ).toBe(true);
  });

  it("rejects legacy schemaVersion 1, unscoped IDs, non-Pascal tagName, bad tokens, and unknown keys", () => {
    const bad: readonly [string, Record<string, unknown>][] = [
      ["unscoped id", themeManifest("editorial")],
      ["bad semver", themeManifest("@a/b", { version: "1.0" })],
      ["missing defaultToc", { ...themeManifest("@a/b"), kind: "template" }],
      ["non-pascal tagName", componentManifest("@a/b", "table-primitive")],
      ["bad token prefix", componentManifest("@a/b", "Table", { tokens: ["shadows.lg"] })],
      ["unknown behavior", componentManifest("@a/b", "Table", { behaviors: ["run-js"] })],
      ["unknown key", themeManifest("@a/b", { rogue: 1 })],
      ["wrong schemaVersion", themeManifest("@a/b", { schemaVersion: 1 })],
    ];
    for (const [label, manifest] of bad) {
      expect(AssetManifestSchema.safeParse(manifest).success, label).toBe(false);
    }
  });

  it("parseAssetManifest wraps failures as asset-manifest-invalid (exit 1)", async () => {
    expect(() => parseAssetManifest("{ broken")).toThrowError(LionReportError);
    await expectAssetError(
      () => parseAssetManifest(JSON.stringify(themeManifest("@a/b", { version: "0.0" })), "m.json"),
      "asset-manifest-invalid",
    );
  });
});

describe("resolveAssetCatalog (4 hermetic tiers + @scope/name + lock.json provenance)", () => {
  it("resolves 4 tiers (1 CLI > 2 .lion-report > 3 plugin > 4 builtin), scans 2-level @scope/name, and ignores .DS_Store", async () => {
    const projectRoot = join(root, "proj");
    const pluginRoot = join(root, "plugin");
    const builtinRoot = join(root, "builtin");
    const cliThemeDir = join(root, "cli-theme");

    await writeThemeDir(join(builtinRoot, "themes", "editorial"), "@lion-report/editorial");
    await writeComponentDir(
      join(builtinRoot, "components", "TableCard"),
      "@lion-report/table-card",
      "TableCard",
    );
    await writeTemplateDir(join(pluginRoot, "templates", "@acme", "brief"), "@acme/brief");
    await writeThemeDir(
      join(projectRoot, ".lion-report", "themes", "@acme", "brand"),
      "@acme/brand",
    );
    await writeFile(join(projectRoot, ".lion-report", "themes", ".DS_Store"), "os-junk");
    await writeFile(
      join(projectRoot, ".lion-report", "themes", "@acme", "brand", ".DS_Store"),
      "os-junk",
    );
    await writeThemeDir(cliThemeDir, "@acme/brand", { version: "0.2.0" });

    const catalog = await resolveAssetCatalog({
      cliThemePath: cliThemeDir,
      projectRoot,
      pluginAssetPacks: [
        { kind: "template", dirPath: join(pluginRoot, "templates", "@acme", "brief") },
      ],
      builtinAssetsDir: builtinRoot,
    });

    expect(catalog.themes.get("@lion-report/editorial")?.tier).toBe(4);
    expect(catalog.themes.get("@lion-report/editorial")?.ownershipState).toBe("builtin");
    expect(catalog.themes.get("@acme/brand")?.tier).toBe(1);
    expect(catalog.themes.get("@acme/brand")?.manifest.version).toBe("0.2.0");
    expect(catalog.templates.get("@acme/brief")?.tier).toBe(3);
    expect(catalog.components.get("TableCard")?.tier).toBe(4);
  });

  it("rejects disallowed .astro / .js / subdirectories inside asset directories", async () => {
    const projectRoot = join(root, "proj-bad-file");
    const compDir = join(projectRoot, ".lion-report", "components", "BadComp");
    await writeComponentDir(compDir, "@acme/bad-comp", "BadComp");
    await writeFile(join(compDir, "BadComp.astro"), "<div/>");
    await expectAssetError(
      () => resolveAssetCatalog({ projectRoot, builtinAssetsDir: join(root, "none") }),
      "disallowed-asset-file",
      1,
    );
  });

  it("disambiguates short names across tiers and throws ambiguous-asset-name (exit 2) on same-tier collision", async () => {
    const projectRoot = join(root, "proj-ambig");
    await writeThemeDir(
      join(projectRoot, ".lion-report", "themes", "@alpha", "paper"),
      "@alpha/paper",
    );
    await writeThemeDir(
      join(projectRoot, ".lion-report", "themes", "@beta", "paper"),
      "@beta/paper",
    );
    const catalog = await resolveAssetCatalog({
      projectRoot,
      builtinAssetsDir: join(root, "none"),
    });
    expect(lookupAssetByRef(catalog.themes, "@alpha/paper", "theme")?.id).toBe("@alpha/paper");
    await expectAssetError(
      () => lookupAssetByRef(catalog.themes, "paper", "theme"),
      "ambiguous-asset-name",
      2,
    );
  });

  it("verifies template requires.components and throws asset-dependency-missing (exit 2)", async () => {
    const projectRoot = join(root, "proj-req");
    await writeTemplateDir(join(projectRoot, ".lion-report", "templates", "deck"), "@acme/deck", {
      requires: { components: ["@acme/missing-card"] },
    });
    const catalog = await resolveAssetCatalog({
      projectRoot,
      builtinAssetsDir: join(root, "none"),
    });
    const tpl = catalog.templates.get("@acme/deck");
    if (tpl === undefined) throw new Error("expected @acme/deck");
    await expectAssetError(
      () => verifyTemplateRequiredComponents(tpl, catalog.componentsById),
      "asset-dependency-missing",
      2,
    );
  });

  it("enforces same-tier duplicate-primitive (even across scopes sharing tagName) and cross-tier override:true", async () => {
    const projectRoot = join(root, "proj-dup");
    await writeComponentDir(
      join(projectRoot, ".lion-report", "components", "@alpha", "card"),
      "@alpha/card",
      "SharedCard",
    );
    await writeComponentDir(
      join(projectRoot, ".lion-report", "components", "@beta", "card"),
      "@beta/card",
      "SharedCard",
    );
    await expectAssetError(
      () => resolveAssetCatalog({ projectRoot, builtinAssetsDir: join(root, "none") }),
      "duplicate-primitive",
      1,
    );

    const overrideRoot = join(root, "proj-override");
    await writeComponentDir(
      join(overrideRoot, ".lion-report", "components", "Callout"),
      "@acme/callout",
      "Callout",
    );
    await expectAssetError(
      () =>
        resolveAssetCatalog({ projectRoot: overrideRoot, builtinAssetsDir: join(root, "none") }),
      "component-override-forbidden",
      1,
    );

    await writeComponentDir(
      join(overrideRoot, ".lion-report", "components", "Callout"),
      "@acme/callout",
      "Callout",
      { override: true },
    );
    const okCatalog = await resolveAssetCatalog({
      projectRoot: overrideRoot,
      builtinAssetsDir: join(root, "none"),
    });
    expect(okCatalog.components.get("Callout")?.tier).toBe(2);
  });

  it("tracks synced vs customized vs local ownership states from .lion-report/lock.json", async () => {
    const projectRoot = join(root, "proj-lock");
    const syncedDir = join(projectRoot, ".lion-report", "themes", "@acme", "synced");
    const customizedDir = join(projectRoot, ".lion-report", "themes", "@acme", "custom");
    const localDir = join(projectRoot, ".lion-report", "themes", "local-only");

    await writeThemeDir(syncedDir, "@acme/synced");
    await writeThemeDir(customizedDir, "@acme/custom");
    await writeThemeDir(localDir, "@local/only");

    const syncedHash = computeAssetDirectoryHash(syncedDir).integrity;
    const initialCustomHash = computeAssetDirectoryHash(customizedDir).integrity;
    // Modify customized theme on disk after recording lockfile hash
    await writeFile(join(customizedDir, "theme.css"), "/* local tweak */\n");

    await writeFile(
      join(projectRoot, ".lion-report", "lock.json"),
      JSON.stringify({
        schemaVersion: "0.1",
        assets: {
          "@acme/synced": {
            kind: "theme",
            version: "0.1.0",
            source: "https://example.test/synced.json",
            integrity: syncedHash,
          },
          "@acme/custom": {
            kind: "theme",
            version: "0.1.0",
            source: "https://example.test/custom.json",
            integrity: initialCustomHash,
          },
        },
      }),
    );

    const catalog = await resolveAssetCatalog({
      projectRoot,
      builtinAssetsDir: join(root, "none"),
    });
    expect(catalog.themes.get("@acme/synced")?.ownershipState).toBe("synced");
    expect(catalog.themes.get("@acme/custom")?.ownershipState).toBe("customized");
    expect(catalog.themes.get("@local/only")?.ownershipState).toBe("local");
  });
});
