---
reactor: true
id: S-01
kind: spec
phase: exploring
depends_on: [D-01, R-01]
ack:
  D-01: f3ffd2624db39514
  R-01: 32a6de5baf21b529
---
# S-01 · Demo v0 Engineering Contract (exploring)

> The wayfinder Destination is this node graduating to `phase: stone` with all three holes closed and `git-reactor check --cohesion` green. It stays honest at `exploring`: the settled frame is below, and exactly three open holes remain, mapped 1-to-1 to wayfinder grilling tickets 02, 03, and 04.

## Settled Frame (from D-01 / R-01)

- Deliverable: a CLI build producing a 100% self-contained single-file `report.html` from `.md` / controlled `.mdx` inputs under the P-01 constraints, using R-01-verified mechanics.
- Pipeline: L2 content -> zero-import Safe MDX AST gate -> L4 catalog contracts -> L1 token binding -> Astro programmatic build with `load()`-time image inlining -> single-file Guard.
- Runtime split: `src/core/` pure Vanilla (gate, catalog, resolver, guard) + `src/cordis/` thin adapter (CLI host, effect lifecycle) + Astro renderer binding.
- Validation surface: 2x2 template x theme matrix (`brief`/`research` x `editorial`/`technical`) plus external `--theme ./DESIGN.md`; bilingual via dual-file `--alt`.
- Empirical pins: astro@7.4.14 + @astrojs/mdx@8.1.6 + cordis@4.0.0-rc.14 + @cordisjs/cli@5.0.0-rc.0 under Node 24 (R-01).

## Open Holes (grill before stone)

- [? T-02: L4 7-primitive Props Zod schemas, semantic slots, CSS token bindings, static fallback rendering, Safe MDX AST literal subset with strict vs non-strict behavior, and the catalog --prompt / --json-schema output contract]
- [? T-03: L1 DESIGN.md editorial/technical palettes, report Frontmatter Zod schema, brief/research template skeletons, --alt bilingual merge & print behavior, local image inlining ceiling & error handling, and assets manifest.json + AssetResolver precedence]
- [? T-04: Core-Shell 1A CLI flags/exit codes/--json envelope, src/core vs src/cordis Fiber lifecycle & vanilla escape hatch, virtual-mdx-plugin + load() image rewrite pipeline wiring, single-file Guard rules, / vs /__playground dual-route contract, and cold-pool lion-report SKILL.md boundary]

## Graduation Criteria

1. All three holes above are resolved by their wayfinder tickets and rewritten here as normative EARS clauses.
2. `phase: stone` is set; `REACTOR_AGENT=1 git-reactor check --cohesion` exits 0 with zero warnings.
3. `REACTOR_AGENT=1 git-reactor ack --all` is refreshed so downstream nodes track this contract's digest.
