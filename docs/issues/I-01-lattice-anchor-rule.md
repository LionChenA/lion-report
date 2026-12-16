---
reactor: true
kind: issue
subkind: plan
phase: exploring
state: done
---
# I-01 · Deferred `lattice` Anchor Cardinality Rule

> Historical governance issue recording why `lattice` anchor cardinality was deferred at Day 0 and how it was activated during V1.2 before cutting over to `reactor-ts`.
> Upstream basis: [basis:: [[D-03-core-shell-runtime-and-governance#^d03f10]]]

## Why Deferred

Day 0 has zero `lattice` nodes, so enforcing anchor cardinality now would gate an empty set and fake rigor. The starter rule set stays minimal (`00-core-hygiene.toml` only) per progressive formalization: rules arrive when the phase they police arrives.

## What Will Be Added

Once the first Demo v0 spec (`S-01`, `S-02`, or `S-03`) graduates to `lattice` and binds real source files, add `.reactor/rules/01-lattice-anchors.toml`, modeled on `~/agent-reactor/.reactor/rules/01-self-governance.toml` (prose reference only, never a `[basis:: ...]` edge):

```toml
[[rules]]
id = "R-LATTICE-ANCHORS"
level = "enforce"
operator = "cardinality"

[rules.select]
phases = ["lattice"]

[rules.params]
metric = "anchors"
min = 1

[rules.remediation]
why = "Every lattice contract must anchor at least one real code, config, or law artifact."
hint = "Add at least one entry to `anchors:` in frontmatter or downgrade `phase` to `stone`."
```

## Steps

- [x] Waited for `S-01`, `S-02`, and `S-03` to reach `lattice` with concrete `anchors:` entries (S-01: 4, S-02: 9, S-03: 8).
- [x] Wrote `.reactor/rules/01-lattice-anchors.toml` and dry-ran `git-reactor rule check-draft` before it went live.
- [x] Ran `git-reactor check` to confirm the rule bites on real lattice nodes.

## Migration Note (`reactor-ts` `0.1.0`)

- Legacy V1.2 `.reactor/rules/*.toml` was retired upon migrating this repository to `reactor-ts` (`0.1.0`), where code anchors live inline via `[anchors:: ...] ^slug-id` and dual-hash verification lives in `.reactor/ledger.toml`.
