# AGENTS.md · lion-report Workspace Manual

> Static single-file HTML report factory: compile plain Markdown into 100% self-contained, offline-openable report HTML. This repo is governed by `git-reactor 0.1.0` (progressive `.md` formalization DAG); unmarked `.md` files are ignored by the governor.

## Mission

`lion-report` turns everyday agent-session reports (Markdown) into deterministic, token-cheap, single-file static HTML: open L1-L4 primitives in, one portable `report.html` out. Themes, templates, and components are versioned assets, never regenerated per session, so style and structure stop drifting. The repo starts self-hosted but keeps community-neutral naming so it can open-source later without renames.

## Demo v0 Boundaries

- Scope: L1-L4 only (Design Tokens, document AST, browser-native behavior primitives, primitive catalog), rendered by Astro (static single-file) over a pure Vanilla core.
- Runtimes: Astro + Vanilla only. No React/Vue/Svelte/Tailwind/shadcn, no `client:*` islands, no heavy interactive components.
- Toolchain: Node 24 + pnpm + TypeScript (strict) + Vitest + Biome/Oxlint.
- Dependency discipline: no heavyweight design libraries in repo deps (`impeccable` stays out; it may run only as an optional external 0-token `impeccable detect` acceptance command).
- Dev-state skills: lightweight spec sources only - `modern-web-guidance` CLI and `@google/design.md` CLI. Usage-state sessions load only the thin cold-pool skill `~/.agents/packages/lion-report/SKILL.md`.
- Roadmap (not Demo v0): L5 Agent Generative UI runtimes, Slide mode, display enhancements (Mermaid->SVG, KaTeX, remote webfonts, image transcoding). AG-UI is explicitly unsupported.

## Wayfinder -> git-reactor Crystallization Seam

Planning lives in the gitignored `.scratch/` (wayfinder map + decision tickets); contracts live in the governed `docs/` graph (premises -> research -> decisions -> specs -> issues). The seam is one-way: every resolved `.scratch/demo-v0/` ticket must be crystallized into the matching `docs/` node, then gated by `REACTOR_AGENT=1 git-reactor check --cohesion` and `ack --all` before the next ticket is claimed. Governed `depends_on` edges must never point into `.scratch/` or into another repository; `.scratch/` files may link into `docs/` freely.

<!-- git-reactor:begin -->
## git-reactor Workspace Governance

This repository governs `.md` specs whose YAML frontmatter sets `reactor: true` (unmarked `.md` files are ignored).
- Skill reference: `skills/agent-reactor/SKILL.md`.
- Binary resolution: `git-reactor` on `PATH`, else `./target/release/git-reactor` or `./target/debug/git-reactor`.
- Always set `REACTOR_AGENT=1` for compact TOON output.
- Discover graph & holes: `status`, `query --holes`, `inspect <id|path>`.
- Opt in `.md` files with `adopt <paths...>`; update digests with `ack --all`.
- Before finishing any turn that edits governed `.md` or anchored files, run `REACTOR_AGENT=1 git-reactor check --cohesion` (even without `git commit`).
- Never emit `Reactor-Override:` trailers when `REACTOR_AGENT=1`.
<!-- git-reactor:end -->
