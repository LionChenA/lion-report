import type { TokenSpec } from "./compiler.ts";

export type BuiltinThemeName = "editorial" | "technical";

const EDITORIAL: TokenSpec = {
  colors: {
    background: { light: "#F8F6F1", dark: "#131312" },
    foreground: { light: "#1A1917", dark: "#EDEAE2" },
    card: { light: "#FFFFFF", dark: "#1B1A18" },
    muted: { light: "#EFECE4", dark: "#242320" },
    "muted-foreground": { light: "#52504A", dark: "#B0ABA0" },
    border: { light: "#DAD5C9", dark: "#33312C" },
    primary: { light: "#1D4058", dark: "#82B3D6" },
    "primary-foreground": { light: "#F8F6F1", dark: "#0E1922" },
    accent: { light: "#A83E28", dark: "#E8826B" },
    "accent-foreground": { light: "#FFFFFF", dark: "#1B0D0A" },
    destructive: { light: "#B42318", dark: "#F2746B" },
    "destructive-foreground": { light: "#FFFFFF", dark: "#1C0B0A" },
  },
  typography: {
    display: {
      fontFamily: 'Georgia, "Songti SC", "Noto Serif CJK SC", serif',
      fontSize: "2.5rem",
      lineHeight: 1.15,
    },
    heading: {
      fontFamily: 'Georgia, "Songti SC", "Noto Serif CJK SC", serif',
      fontSize: "1.5rem",
      lineHeight: 1.25,
    },
    body: {
      fontFamily: '"Helvetica Neue", "PingFang SC", "Microsoft YaHei", sans-serif',
      fontSize: "1rem",
      lineHeight: 1.7,
    },
    mono: {
      fontFamily: '"SF Mono", Menlo, Consolas, monospace',
      fontSize: "0.875rem",
      lineHeight: 1.55,
    },
  },
  rounded: { sm: "4px", md: "8px", lg: "12px" },
  spacing: { xs: "4px", sm: "8px", md: "16px", lg: "24px", xl: "48px" },
};

const TECHNICAL: TokenSpec = {
  colors: {
    background: { light: "#F6F8FA", dark: "#0D1117" },
    foreground: { light: "#161B22", dark: "#E6EDF3" },
    card: { light: "#FFFFFF", dark: "#161B22" },
    muted: { light: "#EAEEF2", dark: "#21262D" },
    "muted-foreground": { light: "#4B5563", dark: "#9BA6B2" },
    border: { light: "#D0D7DE", dark: "#30363D" },
    primary: { light: "#1F4E8C", dark: "#79B8FF" },
    "primary-foreground": { light: "#FFFFFF", dark: "#0B1626" },
    accent: { light: "#9A5510", dark: "#E5A44D" },
    "accent-foreground": { light: "#FFFFFF", dark: "#1C1206" },
    destructive: { light: "#C1292E", dark: "#F47067" },
    "destructive-foreground": { light: "#FFFFFF", dark: "#1F0B0A" },
  },
  typography: {
    display: {
      fontFamily: '"Avenir Next", "Helvetica Neue", "PingFang SC", "Microsoft YaHei", sans-serif',
      fontSize: "2.5rem",
      lineHeight: 1.15,
    },
    heading: {
      fontFamily: '"Avenir Next", "Helvetica Neue", "PingFang SC", "Microsoft YaHei", sans-serif',
      fontSize: "1.5rem",
      lineHeight: 1.25,
    },
    body: {
      fontFamily: '"Avenir Next", "Helvetica Neue", "PingFang SC", "Microsoft YaHei", sans-serif',
      fontSize: "1rem",
      lineHeight: 1.6,
    },
    mono: {
      fontFamily: '"SF Mono", Menlo, Consolas, monospace',
      fontSize: "0.875rem",
      lineHeight: 1.5,
    },
  },
  rounded: { sm: "2px", md: "4px", lg: "8px" },
  spacing: { xs: "4px", sm: "8px", md: "16px", lg: "24px", xl: "40px" },
};

export const BUILTIN_TOKEN_SPECS: Readonly<Record<BuiltinThemeName, TokenSpec>> = {
  editorial: EDITORIAL,
  technical: TECHNICAL,
};
