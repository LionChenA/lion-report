# lion-report · Decision Graph Navigation (M1 Three-Pillar DAG)

> Living contract graph of the `lion-report` single-file HTML report factory, governed by `git-reactor 0.1.0` with **9 governed nodes** arranged as a deep-module Three-Pillar DAG (`1P + 1R + 3D + 3S + 1I`). This README is intentionally unmarked (no `reactor: true`): it is the human/agent navigation map, never a governed node. Every governed node declares one-way `depends_on` edges only; reverse edges, impact closure, and phase monotonicity are computed by the governor.

## Live Four-Phase DAG

```text
================ EXOGENOUS ROOTS (phase: stone) =======================
  P-01  Premise   Context, mission & hard boundaries        (root)
  R-01  Research  Node 24 empirical probe baseline          (root)

================ THREE-PILLAR DECISIONS (phase: stone) ================
  D-01  Decision  Pillar 1: Primitives & Safe MDX gate      <- P-01, R-01
  D-02  Decision  Pillar 2: Themes, config, bilingual/media <- P-01, R-01
  D-03  Decision  Pillar 3: Core-Shell 1A & governance seam <- P-01, R-01

================ BOUND SPECS (phase: lattice, 0 holes) ================
  S-01  Spec      L4 7-primitive catalog & Safe MDX gate    <- D-01, R-01
                  [anchors: src/core/{catalog,gate}/*]
  S-02  Spec      L1 themes, templates, config & assets     <- D-02, R-01
                  [anchors: src/core/{config,tokens,bilingual,media,assets},
                           assets/{themes,templates}/*]
  S-03  Spec      Core-Shell 1A CLI, pipeline & Playground  <- D-03, R-01, S-01, S-02
                  [anchors: src/{cordis,bin,core/{guard,showcase,build,workspace},
                           renderer/astro}, scripts/sync-skill.ts]

================ CLOSED WORK ITEMS (I-01, state: done) ================
  I-01  Issue     Lattice anchor rule landed (.reactor/rules/) <- D-03

================ OUTSIDE THE GRAPH (gitignored) =======================
  .scratch/demo-v0/  wayfinder map + 4 decision tickets (01-04 all resolved;
                     Demo v0 Wayfinder Destination reached)
```

## Directory Index

- `premises/` - exogenous charter (`P-01`, `phase: stone`)
- `research/` - empirical probe baseline (`R-01`, `phase: stone`) + unmarked raw evidence under `research/evidence/`
- `decisions/` - three-pillar architecture verdicts (`D-01`, `D-02`, `D-03`, all `phase: stone`)
- `specs/` - code-aligned engineering contracts (`S-01`, `S-02`, `S-03`, all `phase: lattice`, anchored to real `src/**` + `assets/**` files, zero open `[?...]` holes)
- `issues/` - work items (`I-01`, `kind: issue`, `subkind: plan`, `state: done`; landed `.reactor/rules/01-lattice-anchors.toml`)

## Deep-Module Granularity Rule

Governed nodes split only along real graph-mechanics axes: independent `phase` progression, distinct future `lattice` code-anchor directories, or isolated change blast radii (`D-01` -> `S-01`, `D-02` -> `S-02`, `D-03` -> `S-03` + `I-01`). Every node stays self-contained (~45-120 lines, strictly within `max_doc_lines = 160`); avoid both monolithic multi-pillar specs and thin micro-card stubs.

## Working the Graph

- Inspect: `REACTOR_AGENT=1 git-reactor status`, `inspect <id>`, `query --holes`, `query --cycles`.
- Change: edit a governed node, then run `REACTOR_AGENT=1 git-reactor check --cohesion` before ending the turn.
- Digests: `REACTOR_AGENT=1 git-reactor ack --all` after any upstream edit.
- Planning questions live in `.scratch/demo-v0/` (wayfinder), never as governed nodes; they crystallize into `docs/` one ticket at a time.
