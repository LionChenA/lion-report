import { z } from "zod";
import { parse as parseYaml } from "yaml";
import { splitFrontmatter } from "../config/frontmatter.ts";
import { LionReportError } from "../errors.ts";

/** Fixed semantic color roles (S-02): 12 light keys + 12 matching `-dark` keys per DESIGN.md. */
export const COLOR_ROLES = [
  "background",
  "foreground",
  "card",
  "muted",
  "muted-foreground",
  "border",
  "primary",
  "primary-foreground",
  "accent",
  "accent-foreground",
  "destructive",
  "destructive-foreground",
] as const;

export type SemanticColorRole = (typeof COLOR_ROLES)[number];

export type TokenFontRole = "display" | "heading" | "body" | "mono";

export const FONT_ROLES: readonly TokenFontRole[] = ["display", "heading", "body", "mono"];

export interface FontToken {
  readonly fontFamily: string;
  readonly fontSize: string;
  readonly lineHeight: number;
}

export interface TokenSpec {
  readonly colors: Readonly<Record<SemanticColorRole, Readonly<{ light: string; dark: string }>>>;
  readonly typography: Readonly<Record<TokenFontRole, FontToken>>;
  readonly rounded: Readonly<{ sm: string; md: string; lg: string }>;
  readonly spacing: Readonly<{ xs: string; sm: string; md: string; lg: string; xl: string }>;
}

const HexSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, "must be a #RRGGBB hex color");
const LengthSchema = z.string().regex(/^\d+(?:\.\d+)?(?:px|rem|em)$/, "must be a px/rem/em length");
const FontTokenSchema = z.object({
  fontFamily: z.string().min(1),
  fontSize: z.string().min(1),
  lineHeight: z.number(),
});

const ColorPairsSchema = z
  .object({
    background: HexSchema,
    foreground: HexSchema,
    card: HexSchema,
    muted: HexSchema,
    "muted-foreground": HexSchema,
    border: HexSchema,
    primary: HexSchema,
    "primary-foreground": HexSchema,
    accent: HexSchema,
    "accent-foreground": HexSchema,
    destructive: HexSchema,
    "destructive-foreground": HexSchema,
    "background-dark": HexSchema,
    "foreground-dark": HexSchema,
    "card-dark": HexSchema,
    "muted-dark": HexSchema,
    "muted-foreground-dark": HexSchema,
    "border-dark": HexSchema,
    "primary-dark": HexSchema,
    "primary-foreground-dark": HexSchema,
    "accent-dark": HexSchema,
    "accent-foreground-dark": HexSchema,
    "destructive-dark": HexSchema,
    "destructive-foreground-dark": HexSchema,
  })
  .strict();

const DesignTokensSchema = z.object({
  colors: ColorPairsSchema,
  typography: z
    .object({
      display: FontTokenSchema,
      heading: FontTokenSchema,
      body: FontTokenSchema,
      mono: FontTokenSchema,
    })
    .strict(),
  rounded: z.object({ sm: LengthSchema, md: LengthSchema, lg: LengthSchema }).strict(),
  spacing: z
    .object({
      xs: LengthSchema,
      sm: LengthSchema,
      md: LengthSchema,
      lg: LengthSchema,
      xl: LengthSchema,
    })
    .strict(),
});

function tokensInvalid(message: string, sourcePath?: string): LionReportError {
  return new LionReportError({
    code: "design-tokens-invalid",
    exitCode: 1,
    message,
    diagnostics: [{ severity: "error", code: "design-tokens-invalid", message, file: sourcePath }],
  });
}

export function compileTokenSpec(spec: TokenSpec): string {
  const lines: string[] = [":root {", "  color-scheme: light dark;"];
  for (const role of COLOR_ROLES) {
    const pair = spec.colors[role];
    lines.push(
      `  --color-${role}-light: ${pair.light};`,
      `  --color-${role}-dark: ${pair.dark};`,
      `  --color-${role}: light-dark(${pair.light}, ${pair.dark});`,
    );
  }
  for (const role of FONT_ROLES) {
    const font = spec.typography[role];
    lines.push(
      `  --font-${role}: ${font.fontFamily};`,
      `  --text-${role}: ${font.fontSize};`,
      `  --leading-${role}: ${font.lineHeight};`,
    );
  }
  for (const key of ["sm", "md", "lg"] as const)
    lines.push(`  --rounded-${key}: ${spec.rounded[key]};`);
  for (const key of ["xs", "sm", "md", "lg", "xl"] as const)
    lines.push(`  --spacing-${key}: ${spec.spacing[key]};`);
  lines.push(
    "}",
    'html[data-theme="light"] {',
    "  color-scheme: light;",
    "}",
    'html[data-theme="dark"] {',
    "  color-scheme: dark;",
    "}",
    "",
  );
  return lines.join("\n");
}

type FlatColors = z.infer<typeof ColorPairsSchema>;

const pair = (flat: FlatColors, role: SemanticColorRole): { light: string; dark: string } => ({
  light: flat[role],
  dark: flat[`${role}-dark`],
});

export function compileDesignMdTokens(designMdContent: string, sourcePath?: string): string {
  const split = splitFrontmatter(designMdContent);
  if (split.yamlText === undefined || !split.closed) {
    throw tokensInvalid(
      "DESIGN.md must carry its token block as YAML fenced by --- lines",
      sourcePath,
    );
  }
  let data: unknown;
  try {
    data = parseYaml(split.yamlText);
  } catch (error) {
    throw tokensInvalid(
      `Malformed DESIGN.md YAML: ${error instanceof Error ? error.message : String(error)}`,
      sourcePath,
    );
  }
  const parsed = DesignTokensSchema.safeParse(data);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.map(String).join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw tokensInvalid(`Invalid DESIGN.md tokens — ${detail}`, sourcePath);
  }
  const colors = parsed.data.colors;
  const spec: TokenSpec = {
    colors: {
      background: pair(colors, "background"),
      foreground: pair(colors, "foreground"),
      card: pair(colors, "card"),
      muted: pair(colors, "muted"),
      "muted-foreground": pair(colors, "muted-foreground"),
      border: pair(colors, "border"),
      primary: pair(colors, "primary"),
      "primary-foreground": pair(colors, "primary-foreground"),
      accent: pair(colors, "accent"),
      "accent-foreground": pair(colors, "accent-foreground"),
      destructive: pair(colors, "destructive"),
      "destructive-foreground": pair(colors, "destructive-foreground"),
    },
    typography: parsed.data.typography,
    rounded: parsed.data.rounded,
    spacing: parsed.data.spacing,
  };
  return compileTokenSpec(spec);
}
