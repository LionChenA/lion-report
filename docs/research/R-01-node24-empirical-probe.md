---
reactor: true
id: R-01
kind: research
phase: stone
observed_at: "2026-12-05"
method: "Live empirical probe: 4 self-asserting probe programs, 70/70 assertions, exit-code gated, teardown verified"
scope: "cordis 4.0.0-rc.14 lifecycle/CLI, pure-Vanilla Safe MDX AST gate, astro 7.4.14 programmatic build()/dev() single-file output, all under Node 24.22.1"
sources:
  - "docs/research/evidence/probe-01-report.md"
depends_on: []
---
# R-01 · Node 24 Empirical Probe Baseline (probe-01)

> Distilled from the live probe run of 2026-12-05 (isolated probe workspace, no git repos touched, teardown verified). This node is the empirical root for every Demo v0 implementation decision; raw logs were retained by the parent probe session.

## Verified Environment (exact)

```text
node v24.22.1 · pnpm 11.24.0 (later self-reported 12.25.1; shimmed binary, discrepancy recorded not resolved)
astro 7.4.14 · @astrojs/mdx 8.1.6 · cordis 4.0.0-rc.14 · @cordisjs/cli 5.0.0-rc.0
unified 11.0.5 · remark-parse 11.0.0 · remark-mdx 3.1.1 · zod 4.6.7
Astro 7 bundler = rolldown-vite: vite 8.4.1 + rolldown 1.3.4
```

## Probe Verdicts (70/70 PASS)

| Probe | Subject | Assertions | Key timing |
|---|---|---|---|
| A | cordis 4 RC Fiber lifecycle + CLI error handling | 21/21 | cold start 109-268 ms, full run 0.275 s |
| B | pure-Vanilla Safe MDX 5-node AST gate | 21/21 | full run 0.234 s |
| C | astro 7 programmatic `build()`, external `.mdx`, zero-import components, single file | 20/20 | `build()` 378 ms, `dist/index.html` 2035 B |
| D | astro 7 programmatic `dev()` lifecycle | 8/8 | boot 85 ms, first fetch 1048 ms, `stop()` ECONNREFUSED-verified |

## Cordis 4 RC Gotchas (binding for `src/cordis`)

- No `ctx.start()` / `ctx.stop()` exists in cordis 4 RC; lifecycle is `ctx.effect(acquire -> disposer)` pairs, teardown is `await ctx.fiber.dispose()` in `finally`.
- `fiber.state` is not a disposal signal: root fibers still read ACTIVE(2) after dispose - verify by effects/behavior, never by state.
- Programmatic execution is `await cli.execute(new Input.Argv(argv))`: returns output, throws on syntax errors, never exits. `executeArgv()` calls `process.exit(1)` on any error - reserve it for real CLI entrypoints.
- `CliSyntaxError` does not set `.name` (stays `"Error"`) - detect via `instanceof`.
- Inline options inside `command('...')` source silently parse as positionals; declare options only via `.option('--flag <val>')` chains.
- Service properties are per-access traceable wrappers: never compare by `===` or `instanceof`; keep the instance reference.
- `Cli` construction is side-effect-free outside a loader entry (`Symbol.for('cordis.entry')`) - safe to embed in a build orchestrator. Cold start ~0.1-0.3 s is negligible orchestrator overhead.

## Safe MDX AST Gate (binding for the L4/gate contract)

- Parse-only `unified().use(remarkParse).use(remarkMdx).parse()` never executes JS (tripwire-proven); bare statements fail as parse errors, imports parse as `mdxjsEsm` and must be structurally rejected.
- Five MDX node classes: `mdxjsEsm` (forbid), `mdxFlowExpression` / `mdxTextExpression` (forbid), `mdxJsxFlowElement` / `mdxJsxTextElement` (whitelist tags + static-literal props through Zod).
- Structured errors `{code, message, tag, position}` with unist positions; codes seen: `mdx-esm-forbidden`, `mdx-expression-forbidden`, `client-directive-forbidden`, `non-literal-prop`, `unknown-tag` (strict), `unknown-tag-fallback` warning (non-strict), follow-on `schema-violation`.
- `strict: false` means unknown-tag detection with fallback rendering allowed; keep `strict: true` as the default for unattended builds.
- ESTree literal extraction (Literal / Object / Array / `undefined` / unary) handles props like `items={[{label,value}]}` with exact-match Zod validation.

## Astro 7 Findings (binding for the build pipeline)

- `integrations: [mdx()]` is mandatory in programmatic `build()`; installing `@astrojs/mdx` alone yields a rolldown PARSE_ERROR on `.mdx`.
- External `.mdx` injection: stable `virtual:external-doc/<name>.mdx` specifier resolved by a `resolveId` hook to the real absolute path outside root; companion plugin filters must match `/\.mdx$/` real file paths.
- Image inlining: `assetsInlineLimit`, `passthroughImageService()`, and ImageMetadata-shaped exports all verified INSUFFICIENT; the only working mechanism is the `load()`-time rewrite of `![alt](path)` to `<img src="data:...">` JSX before any transform.
- Single-file recipe verified: `build.inlineStylesheets: 'always'` + `is:inline` scripts + zero `client:*` + no `public/` => dist = exactly one `index.html`.
- Warm build ~0.4 s (M1); `dev()` boots in ~85 ms with `server:{port:0}`, port resolved at `server.address.port`; `stop()` closes the port observably (immediate refetch ECONNREFUSED).

## Upstream Pointer

The strategy-level research report (L1-L5 ecosystem, Grill Q1-Q12 verdicts, open-source asset rules) lives outside this repo at `~/agent-usage/docs/common/research-html-report.md`. It is intentionally NOT a formal `depends_on` edge: cross-repo references stay prose-only so this graph remains self-contained and machine-checkable.
