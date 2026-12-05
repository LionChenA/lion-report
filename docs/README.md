# lion-report · Decision Graph Navigation (Day 0)

> Living contract graph of the `lion-report` single-file HTML report factory, governed by `git-reactor 0.1.0` with **5 governed nodes** on Day 0. This README is intentionally unmarked (no `reactor: true`): it is the human/agent navigation map, never a governed node. Every governed node declares one-way `depends_on` edges only; reverse edges, impact closure, and phase monotonicity are computed by the governor.

## Live Four-Phase DAG

```text
================ EXOGENOUS ROOTS (phase: stone) =======================
  P-01  Premise   Context and hard boundaries              (root)
  R-01  Research  Node 24 empirical probe baseline         (root)

================ CRYSTALLIZED BASE (phase: stone) =====================
  D-01  Decision  Architecture + Grill Q1-Q12 baseline     <- P-01, R-01

================ EXPLORING FRONTIER (phase: exploring) ================
  S-01  Spec      Demo v0 contract, exactly 3 open holes   <- D-01, R-01
                  graduation to stone = wayfinder Destination
  I-01  Issue     Deferred lattice anchor rule (open)      <- D-01

================ OUTSIDE THE GRAPH (gitignored) =======================
  .scratch/demo-v0/  wayfinder map + 4 decision tickets
        one-way crystallization into docs/, gated by
        git-reactor check --cohesion + ack --all
```

## Directory Index

- `premises/` - exogenous premises (`P-01`, `phase: stone`)
- `research/` - empirical baselines (`R-01`, `phase: stone`)
- `decisions/` - crystallized decisions (`D-01`, `phase: stone`)
- `specs/` - engineering contracts (`S-01`, `phase: exploring` until its 3 holes close)
- `issues/` - actionable work items (`I-01`, `kind: issue`, `state: open`)

## Working the Graph

- Inspect: `REACTOR_AGENT=1 git-reactor status`, `inspect <id>`, `query --holes`.
- Change: edit a governed node, then run `REACTOR_AGENT=1 git-reactor check --cohesion` before ending the turn.
- Digests: `REACTOR_AGENT=1 git-reactor ack --all` after any upstream edit.
- Planning questions live in `.scratch/demo-v0/` (wayfinder), never as governed nodes; they crystallize into `docs/` one ticket at a time.
