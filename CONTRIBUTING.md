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

Additional workspace checks:

```bash
pnpm test:ci
pnpm pack:verify
```

All TypeScript files under `src/`, `tests/`, and `scripts/` follow strict compiler settings (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), `oxlint --deny-warnings`, and `oxfmt`.

## Spec Governance (`git-reactor`)

Architecture decisions and normative specifications live in `docs/` and are governed by `git-reactor` (files whose YAML frontmatter sets `reactor: true`; unmarked `.md` files are ignored).

- **External contributors do not need `git-reactor` installed locally.** GitHub Actions runs `REACTOR_AGENT=1 git-reactor check --cohesion` in CI on Linux jobs, and local Git hooks are strictly optional.
- If you edit governed `.md` specs or `lattice`-anchored files and have `git-reactor` installed locally, run `pnpm check:reactor` (`REACTOR_AGENT=1 git-reactor check --cohesion`).
- See [docs/README.md](docs/README.md), [docs/ROADMAP.md](docs/ROADMAP.md), and [docs/issues/I-02-oss-v01-implementation-plan.md](docs/issues/I-02-oss-v01-implementation-plan.md) for the active milestone roadmap.
