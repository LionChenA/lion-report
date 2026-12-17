---
reactor: true
kind: decision
phase: stone
---
# D-04 · Slides: Budgeted Compression, Presets & Plugin/Skill Layering

> Locks the slides verdicts from the 2026-12-13 grill governing what a slide is, how information is compressed, and where slide code and skill live. ^d04f10
> Upstream basis: [basis:: [[P-01-context-and-boundaries#^p01f10]]] · [basis:: [[D-03-core-shell-runtime-and-governance#^d03f10]]]

## Context

Slides exist to accompany a speaker under three hard limits: talk time, audience attention, and reading distance. The central problem is therefore selection (what to keep, what to drop), not layout. The HTML report has no such limits and carries full detail; a slide deck is a compressed projection of the same source.

## Verdict 1 · Toolchain

`pnpm` is the single package manager and Node is the first-class runtime for every package in this repo, including slides. Bun is not used here (Vite/Cordis target Node; Bun-only APIs would break `npx` distribution). Bun stays confined to `agent-usage` internal scripts.

## Verdict 2 · Slide = budgeted compressed view

- One slide carries one claim; its title is a conclusion sentence, the body holds only the minimum supporting evidence.
- Compression is a pipeline step: source -> claim outline -> slides, enforced by a machine-checkable lint (multiple claims per page, non-conclusion title, element count over budget) that fails the build.
- Overflow is routed, never silently dropped: speaker notes, appendix pages, or an anchor link into the HTML report.

## Verdict 3 · Presets `full` / `brief`

Length is a budget parameter, not a template family. Two presets name the density, not the scenario: `full` keeps derivation steps and progression (teaching, slides doubling as handouts); `brief` is conclusion-first with a tight per-slide budget (project introductions, short talks). Concrete numbers (elements per slide, slides per minute) are initial defaults to be tuned against samples such as the ISA407 benchmark. Presets only cap; they never force padding.

## Verdict 4 · Layering of `v0.2` Workspace Plugin & Skill

- The Slides prototype remains isolated on branch `feat/slides` during `v0.1` and migrates into `packages/slides` (`@lion-report/plugin-slides`) in `v0.2`, keeping heavy Slides dependencies out of core `lion-report`.
- Its compression, lint, and render core stays pure Vanilla TypeScript over the shared `unified`/MDAST pipeline (`---` slide boundaries, zero Astro dependency and zero `cordis` imports in core logic).
- A thin Cordis adapter mounts the `slides` service and CLI `command` slot via `ctx.effect` per `D-03`.
- The accompanying skill holds static `SKILL.md` and `references/` only (preset choice and CLI invocation) with zero duplicated implementation or `node_modules`.

## Verdict 5 · Quality metric

Compression quality is measured as key-fact retention against page count (ISA407 baseline: 16 pages, 11/11 core figures retained, 0 forbidden terms). Figures in slides must come from the frozen truth set, never retyped.
