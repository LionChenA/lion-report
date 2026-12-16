# lion-report · Decision Graph Navigation

> Living contract graph of the `lion-report` single-file HTML report factory, governed by `reactor-ts` (`0.1.0`, `1P + 2R + 5D + 3S + 2I`). This README is intentionally unmarked (no `reactor: true`): it is the human/agent navigation map, never a governed node. For the full narrative Demo `0.1` and post-Demo roadmap + feature backlog, read [ROADMAP.md](ROADMAP.md). Every governed node declares inline `[basis:: ...]` and `[anchors:: ...]` edges over single-line `^slug-id` citations; reverse edges, 1-hop `stale` damping, phase monotonicity, and dual-hash waterlines live in `.reactor/ledger.toml`.

## Live Four-Phase DAG

```text
================ EXOGENOUS ROOTS (phase: stone) =======================
  P-01  Premise   Context, mission & hard boundaries        (root)
  R-01  Research  Node 24 Astro Demo v0 empirical baseline  (root)
  R-02  Research  Vanilla pipeline & dual-plugin probe +    (root)
                  M2-C/M2-D Vite 8 + Lightning CSS ledger

================ CRYSTALLIZED DECISIONS (phase: stone) ================
  D-01  Decision  Pillar 1: Primitives & Safe MDX gate      <- P-01, R-01
  D-02  Decision  Pillar 2: Hermetic config, assets & i18n  <- P-01, R-01
  D-03  Decision  Pillar 3: Core-Shell 1A, Vite 8 & seam    <- P-01, R-01
  D-04  Decision  Slides compression, presets & layering    <- P-01, D-03
  D-05  Decision  OSS 0.1 foundation (Vanilla core, Vite 8, <- P-01, D-02, D-03, R-02
                  Lightning CSS, L1/CSP, hermetic add)

================ BOUND OSS 0.1 SPECS (phase: lattice, 0 holes) ========
  S-01  Spec      L4 isomorphic 7-primitive catalog & gate  <- D-01, D-05, R-01, R-02
                  [anchors: src/core/{catalog,gate}/*]
  S-02  Spec      L1 themes, Liquid templates, config & CSS <- D-02, D-05, R-01, R-02
                  [anchors: src/core/{config,i18n,tokens,bilingual,media,
                           assets,render/css-scope.ts}, assets/{themes,templates}/*]
  S-03  Spec      Core-Shell 1A CLI, compiler, Cordis & Vite<- D-03, D-05, R-01, R-02, S-01, S-02
                  [anchors: src/{core,vite,cordis,bin}/*,
                           scripts/{verify-hygiene,sync-skill}.ts]

================ ACTIVE OSS 0.1 WORK ITEMS (phase: exploring) =========
  I-02  Issue     OSS Demo 0.1 & post-Demo plan (open;      <- D-04, D-05
                  M0-M2 done, M3 active)

================ CLOSED WORK ITEMS (state: done) ======================
  I-01  Issue     Historical lattice anchor rule record (retired on reactor-ts cutover) <- D-03

================ UNMARKED & GITIGNORED PLANNING =======================
  docs/ROADMAP.md    Narrative Demo 0.1 & post-Demo roadmap + feature backlog
  .scratch/demo-v0/  Resolved Demo v0 wayfinder map + tickets 01-04
  .scratch/oss-v0.1/ OSS 0.1 wayfinder map, tickets 05-14 & construction checklist
                     (M0-M2 landed; M3 next)
```

## Directory Index

- `ROADMAP.md` - unmarked narrative Demo `0.1` and post-Demo (`v0.2`/`v0.3`/`v1.0`) roadmap, rejected-alternatives log, and prioritized feature backlog
- `premises/` - exogenous charter (`P-01`, `phase: stone`)
- `research/` - empirical probes (`R-01` Astro Demo v0 baseline, `R-02` Vanilla pipeline & CJK/CSP probe + M2 Vite 8 / Lightning CSS ledger note; both `phase: stone`) + unmarked raw evidence under `research/evidence/` (`probe-01-report.md`, `infra-landscape-2026-12.md`, `charts-evaluation-2026-12.md`)
- `decisions/` - three-pillar verdicts (`D-01`, `D-02`, `D-03`, `phase: stone`), `D-04` (slides compression, presets, plugin/skill layering; `phase: stone`, prototype isolated on `feat/slides` for `v0.2`), and `D-05` (OSS `0.1` foundation: 3-kind declarative assets, `manifest 0.1`, L1/CSP, Vanilla compiler + Vite 8 & Lightning CSS toolchain, hermetic `root` config + modding + BCP-47 i18n, shadcn-style `add` & dual chart plugins; `phase: stone`, 0 holes)
- `specs/` - code-aligned engineering contracts (`S-01`, `S-02`, `S-03`, all `phase: lattice`, re-anchored in `M2` to `src/{core,vite,cordis,bin}`, `assets/`, `locales/`, and `scripts/`)
- `issues/` - work items (`I-01` `state: done`, historical V1.2 `.reactor/rules/01-lattice-anchors.toml` record retired on `reactor-ts` cutover; `I-02` `state: open`, OSS Demo `0.1` & post-Demo implementation plan with `M0`–`M2` complete and `M3` active)

## Deep-Module Granularity Rule

Governed nodes split only along real graph-mechanics axes: independent `phase` progression, distinct `lattice` code-anchor directories, or isolated change blast radii (`D-01` -> `S-01`, `D-02` -> `S-02`, `D-03` -> `S-03` + `I-01`). Every node stays self-contained (~45-120 lines, strictly within `max_doc_lines = 160`); avoid both monolithic multi-pillar specs and thin micro-card stubs.

## Working the Graph

- Inspect: `REACTOR_AGENT=1 reactor status`, `REACTOR_AGENT=1 reactor inspect <uri|uri#^slug-id>`.
- In-flight edits: `REACTOR_AGENT=1 reactor check` (non-blocking `exit 0` during worktree exploration).
- Closure & ledger sync: edit governed nodes or anchored code, run `REACTOR_AGENT=1 reactor check --close`, review any `paired_diffs` through an isolated Reviewer Subagent, then run `REACTOR_AGENT=1 reactor sync <target...|--reviewed>`.
- Planning questions live in `.scratch/` (`.scratch/demo-v0/` archived; `.scratch/oss-v0.1/` active), never as governed nodes; they crystallize into `docs/` one ticket at a time.
