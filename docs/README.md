# lion-report · Decision Graph Navigation

> Living contract graph of the `lion-report` single-file HTML report factory, governed by `git-reactor 0.1.0` (`1P + 2R + 5D + 3S + 2I`). This README is intentionally unmarked (no `reactor: true`): it is the human/agent navigation map, never a governed node. For the full narrative Demo `0.1` and post-Demo roadmap + feature backlog, read [ROADMAP.md](ROADMAP.md). Every governed node declares one-way `depends_on` edges only; reverse edges, impact closure, and phase monotonicity are computed by the governor.

## Live Four-Phase DAG

```text
================ EXOGENOUS ROOTS (phase: stone) =======================
  P-01  Premise   Context, mission & hard boundaries        (root)
  R-01  Research  Node 24 Astro Demo v0 empirical baseline  (root)
  R-02  Research  Pure-JS Vanilla pipeline & dual-plugin    (root)
                  7-check empirical probe + budget calibration

================ CRYSTALLIZED DECISIONS (phase: stone) ================
  D-01  Decision  Pillar 1: Primitives & Safe MDX gate      <- P-01, R-01
  D-02  Decision  Pillar 2: Hermetic config, assets & i18n  <- P-01, R-01
  D-03  Decision  Pillar 3: Pure-JS Core-Shell & governance <- P-01, R-01
  D-04  Decision  Slides compression, presets & layering    <- P-01, D-03
  D-05  Decision  OSS 0.1 foundation (pure-JS core, assets, <- P-01, D-02, D-03, R-02
                  L1/CSP, hermetic config, shadcn add)

================ BOUND DEMO v0 SPECS (phase: lattice, 0 holes) ========
  S-01  Spec      L4 7-primitive catalog & Safe MDX gate    <- D-01, R-01
                  [anchors: src/core/{catalog,gate}/*]
  S-02  Spec      L1 themes, templates, config & assets     <- D-02, R-01
                  [anchors: src/core/{config,tokens,bilingual,media,assets},
                           assets/{themes,templates}/*]
  S-03  Spec      Core-Shell 1A CLI, pipeline & Playground  <- D-03, R-01, S-01, S-02
                  [anchors: src/{cordis,bin,core/{guard,showcase,build,workspace},
                           renderer/astro}, scripts/sync-skill.ts]

================ ACTIVE OSS 0.1 WORK ITEMS (phase: exploring) =========
  I-02  Issue     OSS Demo 0.1 & post-Demo plan (open; M0   <- D-04, D-05
                  done, M1-M3 active)

================ CLOSED WORK ITEMS (state: done) ======================
  I-01  Issue     Lattice anchor rule landed (.reactor/rules/) <- D-03

================ UNMARKED & GITIGNORED PLANNING =======================
  docs/ROADMAP.md    Narrative Demo 0.1 & post-Demo roadmap + feature backlog
  .scratch/demo-v0/  Resolved Demo v0 wayfinder map + tickets 01-04
  .scratch/oss-v0.1/ OSS 0.1 wayfinder map, tickets 05-09 (all crystallized
                     into D-05 + R-02) & Demo 0.1 construction checklist
```

## Directory Index

- `ROADMAP.md` - unmarked narrative Demo `0.1` and post-Demo (`v0.2`/`v0.3`/`v1.0`) roadmap, rejected-alternatives log, and prioritized feature backlog
- `premises/` - exogenous charter (`P-01`, `phase: stone`)
- `research/` - empirical probes (`R-01` Astro Demo v0 baseline, `R-02` pure-JS Vanilla & CJK/CSP probe; both `phase: stone`) + unmarked raw evidence under `research/evidence/` (`probe-01-report.md`, `infra-landscape-2026-12.md`, `charts-evaluation-2026-12.md`)
- `decisions/` - three-pillar verdicts (`D-01`, `D-02`, `D-03`, `phase: stone`), `D-04` (slides compression, presets, plugin/skill layering; `phase: stone`, prototype isolated on `feat/slides` for `v0.2`), and `D-05` (OSS `0.1` foundation: 3-kind declarative assets, `manifest 0.1`, L1/CSP, pure-JS Vanilla core, hermetic `root` config + modding + BCP-47 i18n, shadcn-style `add` & dual chart plugins; `phase: stone`, 0 holes)
- `specs/` - code-aligned engineering contracts (`S-01`, `S-02`, `S-03`, all `phase: lattice`, anchored to current Demo v0 `src/**` + `assets/**` files until M2 migration re-anchors them)
- `issues/` - work items (`I-01` `state: done`, `.reactor/rules/01-lattice-anchors.toml`; `I-02` `state: open`, OSS Demo `0.1` & post-Demo implementation plan with M0 complete)

## Deep-Module Granularity Rule

Governed nodes split only along real graph-mechanics axes: independent `phase` progression, distinct future `lattice` code-anchor directories, or isolated change blast radii (`D-01` -> `S-01`, `D-02` -> `S-02`, `D-03` -> `S-03` + `I-01`). Every node stays self-contained (~45-120 lines, strictly within `max_doc_lines = 160`); avoid both monolithic multi-pillar specs and thin micro-card stubs.

## Working the Graph

- Inspect: `REACTOR_AGENT=1 git-reactor status`, `inspect <id>`, `query --holes`, `query --cycles`.
- Change: edit a governed node, then run `REACTOR_AGENT=1 git-reactor check --cohesion` before ending the turn.
- Digests: `REACTOR_AGENT=1 git-reactor ack --all` after any upstream edit.
- Planning questions live in `.scratch/` (`.scratch/demo-v0/` archived; `.scratch/oss-v0.1/` active), never as governed nodes; they crystallize into `docs/` one ticket at a time.
