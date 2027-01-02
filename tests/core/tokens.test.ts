import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { LionReportError } from "../../src/core/errors.ts";
import {
  COLOR_ROLES,
  compileDesignMdTokens,
  type SemanticColorRole,
} from "../../src/core/tokens/compiler.ts";

const ASSETS_THEMES_DIR = fileURLToPath(new URL("../../assets/themes", import.meta.url));
const EDITORIAL_MD = readFileSync(join(ASSETS_THEMES_DIR, "editorial", "DESIGN.md"), "utf8");
const TECHNICAL_MD = readFileSync(join(ASSETS_THEMES_DIR, "technical", "DESIGN.md"), "utf8");

type PaletteRow = readonly [SemanticColorRole, string, string];

const EDITORIAL_HEXES: readonly PaletteRow[] = [
  ["background", "#F8F6F1", "#131312"],
  ["foreground", "#1A1917", "#EDEAE2"],
  ["card", "#FFFFFF", "#1B1A18"],
  ["muted", "#EFECE4", "#242320"],
  ["muted-foreground", "#52504A", "#B0ABA0"],
  ["border", "#DAD5C9", "#33312C"],
  ["primary", "#1D4058", "#82B3D6"],
  ["primary-foreground", "#F8F6F1", "#0E1922"],
  ["accent", "#A83E28", "#E8826B"],
  ["accent-foreground", "#FFFFFF", "#1B0D0A"],
  ["destructive", "#B42318", "#F2746B"],
  ["destructive-foreground", "#FFFFFF", "#1C0B0A"],
];

const TECHNICAL_HEXES: readonly PaletteRow[] = [
  ["background", "#F6F8FA", "#0D1117"],
  ["foreground", "#161B22", "#E6EDF3"],
  ["card", "#FFFFFF", "#161B22"],
  ["muted", "#EAEEF2", "#21262D"],
  ["muted-foreground", "#4B5563", "#9BA6B2"],
  ["border", "#D0D7DE", "#30363D"],
  ["primary", "#1F4E8C", "#79B8FF"],
  ["primary-foreground", "#FFFFFF", "#0B1626"],
  ["accent", "#9A5510", "#E5A44D"],
  ["accent-foreground", "#FFFFFF", "#1C1206"],
  ["destructive", "#C1292E", "#F47067"],
  ["destructive-foreground", "#FFFFFF", "#1F0B0A"],
];

describe("built-in pure-data DESIGN.md themes", () => {
  const editorialCss = compileDesignMdTokens(EDITORIAL_MD, "editorial/DESIGN.md");
  const technicalCss = compileDesignMdTokens(TECHNICAL_MD, "technical/DESIGN.md");

  it("matches every S-02 light/dark hex verbatim with static cascade fallbacks", () => {
    for (const [role, light, dark] of EDITORIAL_HEXES) {
      expect(editorialCss).toContain(`  --color-${role}: ${light};`);
      expect(editorialCss).toContain(`    --color-${role}: ${dark};`);
      expect(editorialCss).toContain(`  --color-${role}: light-dark(${light}, ${dark});`);
    }
    for (const [role, light, dark] of TECHNICAL_HEXES) {
      expect(technicalCss).toContain(`  --color-${role}: ${light};`);
      expect(technicalCss).toContain(`    --color-${role}: ${dark};`);
      expect(technicalCss).toContain(`  --color-${role}: light-dark(${light}, ${dark});`);
    }
  });

  it("emits raw light/dark vars, scheme blocks, @supports fallbacks, typography, radius, spacing, and deterministic bytes", () => {
    expect(editorialCss).toContain(":root {\n  color-scheme: light dark;");
    expect(editorialCss).toContain("@media (prefers-color-scheme: dark) {\n  :root {");
    expect(editorialCss).toContain('html[data-theme="light"] {\n  color-scheme: light;\n}');
    expect(editorialCss).toContain('html[data-theme="dark"] {\n  color-scheme: dark;\n}');
    expect(editorialCss).toContain("@supports not (color: light-dark(white, black)) {");
    expect(editorialCss).toContain("@supports (color: light-dark(white, black)) {");
    expect(editorialCss).toContain(
      '  --font-display: Georgia, "Songti SC", "Noto Serif CJK SC", serif;',
    );
    expect(editorialCss).toContain("  --weight-display: 600;");
    expect(editorialCss).toContain("  --tracking-display: -0.02em;");
    expect(editorialCss).toContain("  --weight-heading: 600;");
    expect(editorialCss).toContain("  --tracking-heading: -0.01em;");
    expect(editorialCss).toContain("  --weight-body: 400;");
    expect(editorialCss).toContain("  --text-mono: 0.875rem;");
    expect(editorialCss).toContain("  --leading-body: 1.7;");
    expect(editorialCss).toContain("  --rounded-lg: 12px;");
    expect(editorialCss).toContain("  --spacing-xl: 48px;");
    expect(technicalCss).toContain("  --leading-body: 1.6;");
    expect(technicalCss).toContain("  --rounded-lg: 8px;");
    expect(technicalCss).toContain("  --spacing-xl: 40px;");
    for (const role of COLOR_ROLES) {
      expect(editorialCss).toContain(`  --color-${role}: light-dark(`);
    }
    expect(compileDesignMdTokens(EDITORIAL_MD, "editorial/DESIGN.md")).toBe(editorialCss);
  });
});

const TOKEN_MD: string = `---
name: Test System
colors:
  background: "#ABCDEF"
  foreground: "#111111"
  card: "#222222"
  muted: "#333333"
  muted-foreground: "#444444"
  border: "#555555"
  primary: "#0A4B7A"
  primary-foreground: "#EEEEEE"
  accent: "#B8422E"
  accent-foreground: "#FFFFFF"
  destructive: "#B42318"
  destructive-foreground: "#FFFFFF"
  background-dark: "#0B1116"
  foreground-dark: "#E7E7E7"
  card-dark: "#1A1A1A"
  muted-dark: "#262626"
  muted-foreground-dark: "#AAAAAA"
  border-dark: "#3A3A3A"
  primary-dark: "#7FA6D6"
  primary-foreground-dark: "#0F1722"
  accent-dark: "#E57A67"
  accent-foreground-dark: "#170C0A"
  destructive-dark: "#F06A60"
  destructive-foreground-dark: "#1A0B0A"
typography:
  display: { fontFamily: "Test Serif, serif", fontSize: "2.5rem", lineHeight: 1.15, fontWeight: 600 }
  heading: { fontFamily: "Test Serif, serif", fontSize: "1.5rem", lineHeight: 1.25 }
  body: { fontFamily: "Test Sans, sans-serif", fontSize: "1rem", lineHeight: 1.6 }
  mono: { fontFamily: "Test Mono, monospace", fontSize: "0.875rem", lineHeight: 1.5 }
rounded: { sm: "2px", md: "6px", lg: "10px" }
spacing: { xs: "2px", sm: "6px", md: "14px", lg: "22px", xl: "44px" }
components:
  card-light:
    backgroundColor: "{colors.card}"
---

## Body
`;

describe("compileDesignMdTokens", () => {
  it("compiles the full DESIGN.md token block and tolerates extra sections", () => {
    const css = compileDesignMdTokens(TOKEN_MD, "DESIGN.md");
    expect(css).toContain("  --color-background: #ABCDEF;");
    expect(css).toContain("  --color-background: light-dark(#ABCDEF, #0B1116);");
    expect(css).toContain("  --font-display: Test Serif, serif;");
    expect(css).toContain("  --weight-display: 600;");
    expect(css).not.toContain("--tracking-display:");
    expect(css).toContain("  --leading-mono: 1.5;");
    expect(css).toContain("  --rounded-md: 6px;");
    expect(css).toContain("  --spacing-xl: 44px;");
    expect(css).not.toContain("backgroundColor");
  });

  const invalidCases: readonly {
    readonly name: string;
    readonly mutate: (source: string) => string;
  }[] = [
    { name: "missing color key", mutate: (s) => s.replace('  background: "#ABCDEF"\n', "") },
    { name: "bad hex", mutate: (s) => s.replace("#ABCDEF", "#12G45Z") },
    {
      name: "unknown color key",
      mutate: (s) =>
        s.replace('  background: "#ABCDEF"', '  background: "#ABCDEF"\n  rogue: "#000000"'),
    },
    { name: "missing typography role", mutate: (s) => s.replace(/  mono: .*\n/, "") },
    { name: "bad length token", mutate: (s) => s.replace('md: "6px"', 'md: "six"') },
    {
      name: "bad fontWeight",
      mutate: (s) => s.replace("fontWeight: 600", "fontWeight: 999"),
    },
    {
      name: "bad letterSpacing",
      mutate: (s) => s.replace("fontWeight: 600", 'letterSpacing: "wide"'),
    },
    {
      name: "unterminated fence",
      mutate: (s) => s.replace("---\n\n## Body", "## no closing fence"),
    },
  ];

  it.each(invalidCases)("fails design-tokens-invalid (exit 1) on $name", ({ mutate }) => {
    try {
      compileDesignMdTokens(mutate(TOKEN_MD));
      expect.fail("expected design-tokens-invalid");
    } catch (error) {
      if (!(error instanceof LionReportError)) throw error;
      expect(error.code).toBe("design-tokens-invalid");
      expect(error.exitCode).toBe(1);
    }
  });
});
