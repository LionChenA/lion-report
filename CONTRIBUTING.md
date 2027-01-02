# Contributing to lion-report

Thank you for contributing to `lion-report`.

## Prerequisites

- **Node.js**: `>= 24.0.0`
- **pnpm**: `12.x` (workspace root `.` plus `packages/*`)

## Setup & Local Verification

```bash
pnpm install
pnpm typecheck
pnpm lint
pnpm fmt:check
pnpm test
```

Additional workspace & release hygiene checks:

```bash
pnpm test:ci
pnpm bundle:runtime -- --check
pnpm verify:hygiene
pnpm verify:determinism
pnpm pack:verify
```

All TypeScript files under `src/`, `tests/`, and `scripts/` follow strict compiler settings (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), `oxlint --deny-warnings`, and `oxfmt`.

## Spec Governance (`reactor-ts`)

Architecture decisions and normative specifications live in `docs/` and are governed by `reactor-ts` (`reactor` CLI, targeting files whose YAML frontmatter sets `reactor: true`; unmarked `.md` files are ignored) against `.reactor/ledger.toml`.

- **External contributors do not need `reactor` installed locally.** GitHub Actions runs `REACTOR_AGENT=1 reactor check --close` when `reactor` is available (skipping with notice until published), and local Git hooks are strictly optional.
- If you edit governed `.md` specs or `lattice`-anchored files and have `reactor` installed locally, run `pnpm check:reactor` (`REACTOR_AGENT=1 reactor check --close`).
- See [docs/README.md](docs/README.md), [docs/ROADMAP.md](docs/ROADMAP.md), and [docs/issues/I-02-oss-v01-implementation-plan.md](docs/issues/I-02-oss-v01-implementation-plan.md) for the active milestone roadmap.
