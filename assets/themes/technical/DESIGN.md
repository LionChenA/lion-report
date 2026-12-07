---
version: alpha
name: "Lion Report Technical"
description: "Cool-slate engineering specification and postmortem report system pairing crisp geometric sans typography with tabular monospace precision."
colors:
  background: "#F6F8FA"
  foreground: "#161B22"
  card: "#FFFFFF"
  muted: "#EAEEF2"
  muted-foreground: "#4B5563"
  border: "#D0D7DE"
  primary: "#1F4E8C"
  primary-foreground: "#FFFFFF"
  accent: "#9A5510"
  accent-foreground: "#FFFFFF"
  destructive: "#C1292E"
  destructive-foreground: "#FFFFFF"
  background-dark: "#0D1117"
  foreground-dark: "#E6EDF3"
  card-dark: "#161B22"
  muted-dark: "#21262D"
  muted-foreground-dark: "#9BA6B2"
  border-dark: "#30363D"
  primary-dark: "#79B8FF"
  primary-foreground-dark: "#0B1626"
  accent-dark: "#E5A44D"
  accent-foreground-dark: "#1C1206"
  destructive-dark: "#F47067"
  destructive-foreground-dark: "#1F0B0A"
typography:
  display:
    fontFamily: '"Avenir Next", "Helvetica Neue", "PingFang SC", "Microsoft YaHei", sans-serif'
    fontSize: "2.5rem"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  heading:
    fontFamily: '"Avenir Next", "Helvetica Neue", "PingFang SC", "Microsoft YaHei", sans-serif'
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.01em"
  body:
    fontFamily: '"Avenir Next", "Helvetica Neue", "PingFang SC", "Microsoft YaHei", sans-serif'
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.6
  mono:
    fontFamily: '"SF Mono", Menlo, Consolas, monospace'
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  sm: "2px"
  md: "4px"
  lg: "8px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "40px"
components:
  page-light:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    padding: "{spacing.lg}"
  page-dark:
    backgroundColor: "{colors.background-dark}"
    textColor: "{colors.foreground-dark}"
    padding: "{spacing.lg}"
  card-light:
    backgroundColor: "{colors.card}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.md}"
    padding: "{spacing.lg}"
  card-dark:
    backgroundColor: "{colors.card-dark}"
    textColor: "{colors.foreground-dark}"
    rounded: "{rounded.md}"
    padding: "{spacing.lg}"
  muted-band-light:
    backgroundColor: "{colors.muted}"
    textColor: "{colors.muted-foreground}"
    rounded: "{rounded.sm}"
    padding: "{spacing.md}"
  muted-band-dark:
    backgroundColor: "{colors.muted-dark}"
    textColor: "{colors.muted-foreground-dark}"
    rounded: "{rounded.sm}"
    padding: "{spacing.md}"
  divider-light:
    backgroundColor: "{colors.border}"
    height: "1px"
  divider-dark:
    backgroundColor: "{colors.border-dark}"
    height: "1px"
  button-primary-light:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    rounded: "{rounded.sm}"
    padding: "10px 20px"
  button-primary-dark:
    backgroundColor: "{colors.primary-dark}"
    textColor: "{colors.primary-foreground-dark}"
    rounded: "{rounded.sm}"
    padding: "10px 20px"
  badge-accent-light:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-foreground}"
    rounded: "{rounded.sm}"
    padding: "4px 10px"
  badge-accent-dark:
    backgroundColor: "{colors.accent-dark}"
    textColor: "{colors.accent-foreground-dark}"
    rounded: "{rounded.sm}"
    padding: "4px 10px"
  button-destructive-light:
    backgroundColor: "{colors.destructive}"
    textColor: "{colors.destructive-foreground}"
    rounded: "{rounded.sm}"
    padding: "10px 20px"
  button-destructive-dark:
    backgroundColor: "{colors.destructive-dark}"
    textColor: "{colors.destructive-foreground-dark}"
    rounded: "{rounded.sm}"
    padding: "10px 20px"
---

## Overview

Lion Report Technical is modeled after engineering RFCs, architecture decision records, and incident reviews operating in `Read` and `Operate` surface modes. Designed for engineers comparing benchmarks, timelines, and system trade-offs, it pairs a cool slate ground (`{colors.background}`) and precision steel-blue accents (`{colors.primary}`) with crisp geometric sans typography (`{typography.body}`) and high-legibility tabular monospace (`{typography.mono}`).

## Colors

Cool slate surfaces (`{colors.background}` / `{colors.background-dark}`) establish an analytical, instrument-grade ground paired with pure white elevated cards in light mode and deep obsidian panels in dark mode (`{colors.card}` / `{colors.card-dark}`). Hairline slate dividers (`{colors.border}` / `{colors.border-dark}`) delineate dense comparison tables and timelines, steel blue (`{colors.primary}` / `{colors.primary-dark}`) anchors primary controls, amber ochre (`{colors.accent}` / `{colors.accent-dark}`) flags warnings and highlights, and signal red (`{colors.destructive}` / `{colors.destructive-dark}`) indicates blocked or failing states at >= 4.5:1 text contrast.

## Typography

Display, heading, and body levels share a clean offline geometric sans stack (`{typography.display}`, `{typography.heading}`, `{typography.body}`) tuned to `1rem / 1.6` for rapid scanning across technical prose and bilingual CJK/Latin labels. Monospace (`{typography.mono}`) is enforced across timestamps, deltas, numeric KPIs, and inline identifiers with `tabular-nums` alignment so benchmark columns line up vertically.

## Layout

Brief reports constrain content to a `72ch` single column; research reports anchor a sticky desktop TOC (`>= 1024px`) beside a `68ch`–`75ch` reading lane. Root shells set `overflow-x: clip`, wide tables and multi-column KPI grids stay within `min-width: 0` fluid tracks and scroll wrappers, and tight `{spacing.xl}` (`40px`) section cadence keeps dense engineering specifications scannable without wasted vertical void.

## Elevation & Depth

Depth comes strictly from high-contrast `1px` structural hairlines (`{colors.border}` / `{colors.border-dark}`) and stepped neutral planes (`{colors.background}` → `{colors.muted}` → `{colors.card}`). Interactive surfaces use crisp border and `color-mix(in oklab, ...)` tint shifts rather than diffuse blurs or decorative shadows.

## Shapes

Sharp engineering geometry uses `{rounded.sm}` (`2px`) for status badges and inline controls, `{rounded.md}` (`4px`) for data cards, tables, and code containers, and `{rounded.lg}` (`8px`) for summary panels. Consistent tight radii reinforce tabular alignment.

## Components

- **Header & Controls**: Sole `<h1>` heading (`{typography.display}`), monospace-aligned metadata badges, and compact rectangular toggles (`{components.button-primary-light}` / `{components.button-primary-dark}`) with high-contrast `:focus-visible` rings.
- **Data Cards & Callouts**: Flat `1px`-bordered containers (`{components.card-light}` / `{components.card-dark}`) and muted diagnostic bands (`{components.muted-band-light}` / `{components.muted-band-dark}`) without nested card chrome.
- **Tables, Timelines & Decisions**: Hairline grids (`{components.divider-light}` / `{components.divider-dark}`), `tabular-nums` cell alignment, highlighted column emphasis, and semantic status pills (`{components.badge-accent-light}` / `{components.badge-accent-dark}`).

## Do's and Don'ts

### Do:
- **Do** enforce `font-variant-numeric: tabular-nums` on every KPI value, delta, timeline date, and comparison table cell.
- **Do** reference only compiled `--color-*`, `--font-*`, `--rounded-*`, and `--spacing-*` CSS variables and `light-dark()` pairs.

### Don't:
- **Don't** introduce external network assets, `@import` rules, `client:*` directives, or inline `<script>` tags inside components.
- **Don't** use raw un-tokenized hex literals or directional arrows as a substitute for explicit semantic tones.
