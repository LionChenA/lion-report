---
version: alpha
name: "Lion Report Editorial"
description: "Warm-paper editorial report system pairing classical serif display typography with disciplined slate-navy and vermilion accents for long-form analysis."
colors:
  background: "#F8F6F1"
  foreground: "#1A1917"
  card: "#FFFFFF"
  muted: "#EFECE4"
  muted-foreground: "#52504A"
  border: "#DAD5C9"
  primary: "#1D4058"
  primary-foreground: "#F8F6F1"
  accent: "#A83E28"
  accent-foreground: "#FFFFFF"
  destructive: "#B42318"
  destructive-foreground: "#FFFFFF"
  background-dark: "#131312"
  foreground-dark: "#EDEAE2"
  card-dark: "#1B1A18"
  muted-dark: "#242320"
  muted-foreground-dark: "#B0ABA0"
  border-dark: "#33312C"
  primary-dark: "#82B3D6"
  primary-foreground-dark: "#0E1922"
  accent-dark: "#E8826B"
  accent-foreground-dark: "#1B0D0A"
  destructive-dark: "#F2746B"
  destructive-foreground-dark: "#1C0B0A"
typography:
  display:
    fontFamily: 'Georgia, "Songti SC", "Noto Serif CJK SC", serif'
    fontSize: "2.5rem"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  heading:
    fontFamily: 'Georgia, "Songti SC", "Noto Serif CJK SC", serif'
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.01em"
  body:
    fontFamily: '"Helvetica Neue", "PingFang SC", "Microsoft YaHei", sans-serif'
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.7
  mono:
    fontFamily: '"SF Mono", Menlo, Consolas, monospace'
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.55
rounded:
  sm: "4px"
  md: "8px"
  lg: "12px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "48px"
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

Lion Report Editorial draws from broadsheet journals and archival research monographs, targeting the `Read` surface mode for executives, analysts, and technical authors reviewing self-contained session reports. Every page projects unhurried editorial authority through warm-tinted rag paper (`{colors.background}`), classical serif titles (`{typography.display}`), and calm slate-navy interactive anchors (`{colors.primary}`) balanced by restrained vermilion editorial marks (`{colors.accent}`).

## Colors

The warm paper canvas (`{colors.background}` / `{colors.background-dark}`) and warm-tinted muted bands (`{colors.muted}` / `{colors.muted-dark}`) avoid sterile white glare while keeping elevated cards crisp (`{colors.card}` / `{colors.card-dark}`). Structural hairlines (`{colors.border}` / `{colors.border-dark}`) separate content regions without heavy boxes. Primary slate navy (`{colors.primary}` / `{colors.primary-dark}`) guides links and focus states, vermilion (`{colors.accent}` / `{colors.accent-dark}`) highlights editorial verdicts and cautions, and crimson (`{colors.destructive}` / `{colors.destructive-dark}`) is reserved strictly for danger states, all maintaining at least 4.5:1 body text contrast and 3:1 UI contrast in both schemes.

## Typography

Display and section headings use offline classical serif stacks (`{typography.display}`, `{typography.heading}`) with balanced line wrapping for bilingual Chinese and English titles. Long-form prose sits at `1rem` with an airy `1.7` line height (`{typography.body}`), capped between `68ch` and `75ch` for sustained reading comfort. Inline code, timestamps, and metrics use monospace (`{typography.mono}`) with `tabular-nums` alignment across tables, timelines, and KPI grids.

## Layout

Single-column briefs cap at `72ch`, while research reports expand into a structured reading grid with a sticky sidebar table of contents (`>= 1024px`) paired with a `68ch`–`75ch` prose column. Root containers enforce `overflow-x: clip`, wide comparison tables and figures receive isolated horizontal scroll containers (`min-width: 0`), and vertical rhythm spaces section breaks at `{spacing.xl}` while keeping caption and metadata groups compact (`{spacing.xs}`–`{spacing.sm}`).

## Elevation & Depth

Hierarchy relies on tonal surface stepping (`{colors.background}` → `{colors.muted}` → `{colors.card}`) and crisp `1px` borders (`{colors.border}` / `{colors.border-dark}`) rather than drop shadows. Callouts and decision records pair soft `color-mix(in oklab, ...)` surface tints with `3px` leading accent rules, keeping static report reading calm on screen and clean on paper.

## Shapes

Corners follow a warm, measured geometric scale: `{rounded.sm}` (`4px`) for inline badges and header toggle pills, `{rounded.md}` (`8px`) for cards, callouts, tables, and figures, and `{rounded.lg}` (`12px`) for major summary bands. Nested figures inside cards step down one radius rung cleanly.

## Components

- **Header & Toggles**: Sole `<h1>` title (`{typography.display}`), optional subtitle, deterministic metadata row, and compact action pills (`{components.button-primary-light}` / `{components.button-primary-dark}`) with instant `:focus-visible` outlines.
- **Summary & Callouts**: Elevated summary lead card (`{components.card-light}` / `{components.card-dark}`) and semantic callout bands (`{components.muted-band-light}` / `{components.muted-band-dark}`) tinted by tone without card-in-card nesting.
- **Tables, KPIs & Timelines**: Crisp `1px` dividers (`{components.divider-light}` / `{components.divider-dark}`), tabular numerals, optional highlighted comparison columns, and inline status badges (`{components.badge-accent-light}` / `{components.badge-accent-dark}`).

## Do's and Don'ts

### Do:
- **Do** derive every surface, border, and semantic state from CSS custom properties and `light-dark()` tokens compiled from this frontmatter.
- **Do** honor `prefers-reduced-motion: reduce`, `prefers-color-scheme`, and `@media print` light-paper overrides across all report templates.

### Don't:
- **Don't** load remote fonts, external stylesheets, client-side JavaScript islands, or unrequested decorative gradients.
- **Don't** hardcode hex colors outside this frontmatter or nest elevated cards inside other cards.
