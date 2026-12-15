import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  lookupAssetByRef,
  resolveAssetCatalog,
  verifyTemplateRequiredComponents,
} from "../../src/core/assets/resolver.ts";
import { BUILTIN_PRIMITIVES } from "../../src/core/catalog/builtin.ts";
import {
  deriveComponentHostTag,
  scopeComponentStylesheet,
  verifyStylesheetSecurity,
} from "../../src/core/render/css-scope.ts";
import { createLockedLiquidEngine, parseLiquidTemplate } from "../../src/core/render/liquid.ts";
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
  { label: "Astro :global()", pattern: /:global\(/i },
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

describe("built-in isomorphic manifest 0.1 asset matrix", () => {
  it("resolves 2 themes, 2 templates, and all 7 primitives at Tier 4 with 100% pure-data files", async () => {
    const isolatedRoot = await mkdtemp(join(tmpdir(), "lr-builtin-assets-"));
    const catalog = await resolveAssetCatalog({
      projectRoot: isolatedRoot,
    });

    expect([...catalog.themes.keys()].sort()).toEqual([
      "@lion-report/editorial",
      "@lion-report/technical",
    ]);
    expect([...catalog.templates.keys()].sort()).toEqual([
      "@lion-report/brief",
      "@lion-report/research",
    ]);

    const expectedPrimitives = BUILTIN_PRIMITIVES.map((p) => p.name).sort();
    expect([...catalog.components.keys()].sort()).toEqual(expectedPrimitives);

    for (const theme of catalog.themes.values()) {
      expect(theme.tier).toBe(4);
      expect(theme.ownershipState).toBe("builtin");
      expect(theme.files).toContain("DESIGN.md");
      expect(theme.files).toContain("theme.css");
    }

    const brief = lookupAssetByRef(catalog.templates, "brief", "template");
    const research = lookupAssetByRef(catalog.templates, "research", "template");
    expect(brief?.tier).toBe(4);
    expect(brief?.manifest.defaultToc).toBe(false);
    expect(research?.tier).toBe(4);
    expect(research?.manifest.defaultToc).toBe(true);
    if (brief !== undefined) verifyTemplateRequiredComponents(brief, catalog.componentsById);
    if (research !== undefined) verifyTemplateRequiredComponents(research, catalog.componentsById);

    const liquid = createLockedLiquidEngine();
    for (const tpl of catalog.templates.values()) {
      const layoutPath = join(tpl.dirPath, "layout.liquid");
      parseLiquidTemplate(liquid, await readFile(layoutPath, "utf8"), layoutPath);
      verifyStylesheetSecurity(await readFile(join(tpl.dirPath, "style.css"), "utf8"));
      if (tpl.files.includes("print.css")) {
        verifyStylesheetSecurity(await readFile(join(tpl.dirPath, "print.css"), "utf8"));
      }
    }

    for (const component of catalog.components.values()) {
      expect(component.tier).toBe(4);
      const tplPath = join(component.dirPath, "template.liquid");
      parseLiquidTemplate(liquid, await readFile(tplPath, "utf8"), tplPath);
      const css = await readFile(join(component.dirPath, "style.css"), "utf8");
      const scoped = scopeComponentStylesheet({
        css,
        hostTag: deriveComponentHostTag(component.id),
        componentKind: component.manifest.componentKind,
        file: join(component.dirPath, "style.css"),
      });
      expect(scoped).toContain(deriveComponentHostTag(component.id));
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

  it("contains zero .astro/.js/.ts files and zero forbidden patterns in all .liquid/.css files", async () => {
    const allFiles = await collectAssetFiles(ASSETS_DIR);
    expect(
      allFiles.filter((file) => [".astro", ".js", ".ts", ".mjs"].includes(extname(file))),
    ).toEqual([]);

    const sourceFiles = allFiles.filter((file) => {
      const ext = extname(file);
      return ext === ".liquid" || ext === ".css";
    });
    // 2 layouts + 7 component templates = 9 .liquid; 2 theme.css + 2 template style.css + 2 print.css + 7 component style.css = 13 .css => 22 files
    expect(sourceFiles).toHaveLength(22);

    for (const file of sourceFiles) {
      const text = await readFile(file, "utf8");
      for (const { label, pattern } of FORBIDDEN_PATTERNS) {
        expect(pattern.test(text), `${file} matched forbidden ${label}`).toBe(false);
      }
    }
  });
});
