import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { AssetManifestSchema, parseAssetManifest } from "../../src/core/assets/manifest.ts";
import { resolveAssetCatalog } from "../../src/core/assets/resolver.ts";
import { LionReportError } from "../../src/core/errors.ts";

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "lr-assets-"));
});

async function writeManifestAt(assetDir: string, manifest: Record<string, unknown>): Promise<void> {
  await mkdir(assetDir, { recursive: true });
  await writeFile(join(assetDir, "manifest.json"), JSON.stringify(manifest));
}

async function expectCatalogError(
  run: () => Promise<unknown> | unknown,
  code: string,
): Promise<void> {
  try {
    await run();
  } catch (error) {
    if (!(error instanceof LionReportError)) throw error;
    expect(error.code).toBe(code);
    expect(error.exitCode).toBe(1);
    return;
  }
  expect.fail(`expected LionReportError ${code}`);
}

const BRIEF_MANIFEST = {
  kind: "template",
  schemaVersion: 1,
  name: "brief",
  version: "2.0.0",
  description: "d",
  entry: "layout.html",
  defaultToc: true,
};

function themeManifest(name: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    kind: "theme",
    schemaVersion: 1,
    name,
    version: "1.2.3",
    description: "d",
    entry: "theme.css",
    ...extra,
  };
}

function componentManifest(
  name: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    kind: "component",
    schemaVersion: 1,
    name,
    version: "1.0.0",
    description: "d",
    entry: "index.js",
    ...extra,
  };
}

describe("asset manifest schema", () => {
  it("accepts valid theme, template, and component manifests", () => {
    expect(AssetManifestSchema.safeParse(themeManifest("editorial")).success).toBe(true);
    expect(AssetManifestSchema.safeParse(BRIEF_MANIFEST).success).toBe(true);
    expect(AssetManifestSchema.safeParse(componentManifest("Table")).success).toBe(true);
  });

  it("rejects malformed manifests", () => {
    const bad: readonly [string, Record<string, unknown>][] = [
      ["bad semver", themeManifest("x", { version: "1.0" })],
      ["absolute entry", themeManifest("x", { entry: "/abs.css" })],
      ["parent escape", themeManifest("x", { entry: "../escape.css" })],
      ["bad extraCss", themeManifest("x", { extraCss: "\\unc.css" })],
      ["missing defaultToc", { ...themeManifest("x"), kind: "template" }],
      ["non-pascal component", componentManifest("table-primitive")],
      ["unknown key", themeManifest("x", { rogue: 1 })],
      ["wrong schemaVersion", themeManifest("x", { schemaVersion: 2 })],
    ];
    for (const [label, manifest] of bad) {
      expect(AssetManifestSchema.safeParse(manifest).success, label).toBe(false);
    }
  });

  it("parseAssetManifest wraps failures as asset-manifest-invalid (exit 1)", async () => {
    expect(() => parseAssetManifest("{ broken")).toThrowError(LionReportError);
    await expectCatalogError(
      () => parseAssetManifest(JSON.stringify(themeManifest("x", { version: "0.0" })), "m.json"),
      "asset-manifest-invalid",
    );
  });
});

describe("resolveAssetCatalog (5 tiers)", () => {
  it("overrides lower tiers and reports tier numbers", async () => {
    const projectRoot = join(root, "proj");
    const userRoot = join(root, "user");
    const pluginRoot = join(root, "plugin");
    const builtinRoot = join(root, "builtin");
    const cliThemeDir = join(root, "cli-theme");
    await writeManifestAt(join(builtinRoot, "themes", "editorial"), themeManifest("editorial"));
    await writeManifestAt(join(builtinRoot, "components", "Table"), componentManifest("Table"));
    await writeManifestAt(
      join(userRoot, "themes", "editorial"),
      themeManifest("editorial", { extraCss: "extra.css" }),
    );
    await writeManifestAt(join(pluginRoot, "templates", "brief"), BRIEF_MANIFEST);
    await writeManifestAt(
      join(projectRoot, ".lion-report", "themes", "brand"),
      themeManifest("brand"),
    );
    await writeManifestAt(cliThemeDir, themeManifest("brand"));
    const catalog = await resolveAssetCatalog({
      cliThemePath: cliThemeDir,
      projectRoot,
      userConfigDir: userRoot,
      pluginAssetsDir: pluginRoot,
      builtinAssetsDir: builtinRoot,
    });
    expect(catalog.themes.get("editorial")?.tier).toBe(3);
    expect(catalog.themes.get("editorial")?.extraCssPath).toBe(
      join(userRoot, "themes", "editorial", "extra.css"),
    );
    const brand = catalog.themes.get("brand");
    expect(brand?.tier).toBe(1);
    expect(brand?.entryPath).toBe(join(cliThemeDir, "theme.css"));
    const brief = catalog.templates.get("brief");
    expect(brief?.tier).toBe(4);
    expect(brief?.manifest.defaultToc).toBe(true);
    const table = catalog.components.get("Table");
    expect(table?.tier).toBe(5);
    expect(table?.entryPath).toBe(join(builtinRoot, "components", "Table", "index.js"));
  });

  it("fails duplicate-asset on same-tier theme name collisions", async () => {
    const userRoot = join(root, "user");
    await writeManifestAt(join(userRoot, "themes", "one"), themeManifest("editorial"));
    await writeManifestAt(join(userRoot, "themes", "two"), themeManifest("editorial"));
    await expectCatalogError(
      () => resolveAssetCatalog({ userConfigDir: userRoot, builtinAssetsDir: join(root, "none") }),
      "duplicate-asset",
    );
  });

  it("fails duplicate-primitive on same-tier component name collisions", async () => {
    const projectRoot = join(root, "proj");
    await writeManifestAt(
      join(projectRoot, ".lion-report", "components", "a"),
      componentManifest("Table"),
    );
    await writeManifestAt(
      join(projectRoot, ".lion-report", "components", "b"),
      componentManifest("Table"),
    );
    await expectCatalogError(
      () => resolveAssetCatalog({ projectRoot, builtinAssetsDir: join(root, "none") }),
      "duplicate-primitive",
    );
  });

  it("requires override:true for cross-tier component overrides", async () => {
    const projectRoot = join(root, "proj");
    const builtinRoot = join(root, "builtin");
    const projectComponent = join(projectRoot, ".lion-report", "components", "Table");
    await writeManifestAt(join(builtinRoot, "components", "Table"), componentManifest("Table"));
    await writeManifestAt(projectComponent, componentManifest("Table"));
    await expectCatalogError(
      () => resolveAssetCatalog({ projectRoot, builtinAssetsDir: builtinRoot }),
      "component-override-forbidden",
    );
    await writeManifestAt(projectComponent, componentManifest("Table", { override: true }));
    const catalog = await resolveAssetCatalog({ projectRoot, builtinAssetsDir: builtinRoot });
    expect(catalog.components.get("Table")?.tier).toBe(2);
  });

  it("returns empty catalogs when no tier directories exist", async () => {
    const catalog = await resolveAssetCatalog({
      projectRoot: join(root, "none"),
      userConfigDir: join(root, "none2"),
      builtinAssetsDir: join(root, "none3"),
    });
    expect(catalog.themes.size).toBe(0);
    expect(catalog.templates.size).toBe(0);
    expect(catalog.components.size).toBe(0);
  });

  it("supports direct DESIGN.md cliThemePath, programmatic pluginAssets, and built-in Callout override protection", async () => {
    const directDesignMd = join(root, "custom-DESIGN.md");
    await writeFile(directDesignMd, "---\nname: Custom\n---\n", "utf8");
    const projectRoot = join(root, "proj-override");
    await writeManifestAt(
      join(projectRoot, ".lion-report", "components", "Callout"),
      componentManifest("Callout"),
    );
    await expectCatalogError(
      () => resolveAssetCatalog({ projectRoot, builtinAssetsDir: join(root, "none") }),
      "component-override-forbidden",
    );
    const catalog = await resolveAssetCatalog({
      cliThemePath: directDesignMd,
      projectRoot: join(root, "clean"),
      userConfigDir: join(root, "clean-user"),
      builtinAssetsDir: join(root, "none"),
      pluginAssets: [
        {
          manifest: {
            kind: "theme",
            schemaVersion: 1,
            name: "plugin-nord",
            version: "1.0.0",
            description: "Nord",
            entry: "DESIGN.md",
          },
          tier: 4,
          dirPath: join(root, "plug"),
          entryPath: join(root, "plug", "DESIGN.md"),
        },
      ],
    });
    expect(catalog.themes.get("cli-design-md")?.entryPath).toBe(directDesignMd);
    expect(catalog.themes.get("plugin-nord")?.tier).toBe(4);
  });
});
