---
title: "Prose Basic Fixture"
subtitle: "Pure GFM baseline without custom primitives"
lang: en
summary: "Baseline prose document for check and build latency budgets."
---

## Executive Summary

Plain Markdown documents should compile quickly and deterministically into a single self-contained HTML file with zero external network requests.

- Zero JSX primitives
- Zero code highlight blocks or math formulas
- Standard GFM tables, lists, and blockquotes

## Benchmark Table

| Stage | Target Budget | Notes |
| --- | --- | --- |
| `check` | `<= 250ms` | Frontmatter, config, AST gate |
| `build` | `<= 400ms` | Full single-file HTML output |

> Determinism requires identical SHA-256 digests across different `TZ` and `LC_ALL` environments.
