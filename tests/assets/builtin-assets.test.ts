import { mkdtemp, readdir, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { resolveAssetCatalog } from "../../src/core/assets/resolver.ts";
import { BUILTIN_PRIMITIVES } from "../../src/core/catalog/builtin.ts";
import { compileDesignMdTokens, compileTokenSpec } from "../../src/core/tokens/compiler.ts";
import { BUILTIN_TOKEN_SPECS } from "../../src/core/tokens/palettes.ts";

const ASSETS_DIR = fileURLToPath(new URL("../../assets", import.meta.url));
const FORBIDDEN_PATTERNS: readonly { readonly label: string; readonly pattern: RegExp }[] = [
  { label: "client:* directive", pattern: /\bclient:[a-z-]+/i },
  { label: "src/core import", pattern: /src\/core\b/ },
  { label: "<script tag", pattern: /<script\b/i },
  { label: "external URL", pattern: /https?:\/\//i },
  { label: "css url()", pattern: /\burl\(/i },
  { label: "css @import", pattern: /@import\b/i },
];

async function collectAssetFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectAssetFiles(full)));
    } else if (entry.isFile()) {
      files.push(full);
    }
  }
  return files.sort();
}

describe("built-in 2x2 asset matrix", () => {
  it("resolves 2 themes, 2 templates, and all 7 primitives at Tier 5", async () => {
    const isolatedRoot = await mkdtemp(join(tmpdir(), "lr-builtin-assets-"));
    const catalog = await resolveAssetCatalog({
      projectRoot: isolatedRoot,
      userConfigDir: join(isolatedRoot, "user"),
    });

    expect([...catalog.themes.keys()].sort()).toEqual(["editorial", "technical"]);
    expect([...catalog.templates.keys()].sort()).toEqual(["brief", "research"]);

    const expectedPrimitives = BUILTIN_PRIMITIVES.map((p) => p.name).sort();
    expect([...catalog.components.keys()].sort()).toEqual(expectedPrimitives);

    for (const theme of catalog.themes.values()) {
      expect(theme.tier).toBe(5);
      expect((await stat(theme.entryPath)).isFile()).toBe(true);
      expect(theme.extraCssPath).toBeDefined();
      if (theme.extraCssPath !== undefined) {
        expect((await stat(theme.extraCssPath)).isFile()).toBe(true);
      }
    }

    const brief = catalog.templates.get("brief");
    const research = catalog.templates.get("research");
    expect(brief?.tier).toBe(5);
    expect(brief?.manifest.defaultToc).toBe(false);
    expect(research?.tier).toBe(5);
    expect(research?.manifest.defaultToc).toBe(true);
    if (brief !== undefined) expect((await stat(brief.entryPath)).isFile()).toBe(true);
    if (research !== undefined) expect((await stat(research.entryPath)).isFile()).toBe(true);

    for (const component of catalog.components.values()) {
      expect(component.tier).toBe(5);
      expect((await stat(component.entryPath)).isFile()).toBe(true);
    }
  });

  it("compiles editorial and technical DESIGN.md tokens identically to built-in palettes", async () => {
    for (const themeName of ["editorial", "technical"] as const) {
      const designPath = join(ASSETS_DIR, "themes", themeName, "DESIGN.md");
      const content = await readFile(designPath, "utf8");
      const compiled = compileDesignMdTokens(content, designPath);
      expect(compiled).toContain("--color-background:");
      expect(compiled).toContain("light-dark(");
      expect(compiled).toBe(compileTokenSpec(BUILTIN_TOKEN_SPECS[themeName]));
    }
  });

  it("enforces zero client directives, src/core imports, scripts, external URLs, or @import in .astro/.css", async () => {
    const allFiles = await collectAssetFiles(ASSETS_DIR);
    const sourceFiles = allFiles.filter((file) => {
      const ext = extname(file);
      return ext === ".astro" || ext === ".css";
    });

    expect(sourceFiles).toHaveLength(11);

    for (const file of sourceFiles) {
      const text = await readFile(file, "utf8");
      for (const { label, pattern } of FORBIDDEN_PATTERNS) {
        expect(pattern.test(text), `${file} matched forbidden ${label}`).toBe(false);
      }
    }
  });
});
