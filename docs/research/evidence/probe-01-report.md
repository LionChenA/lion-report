> Raw evidence copy of the probe-01 run (2026-12-05). Unmarked on purpose: raw evidence, not a governed node. Distilled conclusions live in [../R-01-node24-empirical-probe.md](../R-01-node24-empirical-probe.md).

# Wayfinder Ticket 01 — Probe Report
## Verify Astro 7 + Safe MDX + Cordis 4 RC Mechanics under Node 24

**Date**: 2026-12-05 (probe executed live)
**Workspace**: `/var/folders/l8/h8s8zc0902q27p30cdn0xqkw0000gn/T/tmp.aIYmyNeKwA/probe-01` (isolated; no other paths touched; no git repos touched)
**Verdict**: **ALL FOUR PROBES PASS** — A ✅ · B ✅ · C ✅ · D ✅

| Probe | Subject | Result | Key timing |
|---|---|---|---|
| A | `cordis@4.0.0-rc.14` + `@cordisjs/cli@5.0.0-rc.0` lifecycle & error handling | **PASS** (21/21 assertions) | cold start 109–268 ms, full run 0.275 s |
| B | Pure vanilla Safe MDX 5-node AST gate | **PASS** (21/21 assertions) | full run 0.234 s |
| C | `astro@7.4.14` programmatic `build()`, external virtual `.mdx`, zero-import components, single-file output | **PASS** (20/20 assertions) | `build()` 378 ms, `dist/index.html` 2035 bytes |
| D | `astro@7.4.14` programmatic `dev()` lifecycle | **PASS** (8/8 assertions) | `dev()` start 85 ms, first fetch 1048 ms |

Teardown: verified clean (see §6). Dev server port closed, zero stray processes.

---

## 1. Environment

```
node -v   → v24.22.1            (/Users/lion/.vite-plus/bin/node)
pnpm -v   → 11.24.0             (/opt/homebrew/bin/pnpm)
```
⚠️ Version discrepancy observed: `pnpm -v` reports **11.24.0** but the install run printed "Done in 4.9s using **pnpm v12.25.1**" and a later `pnpm -v` in the same session reported **12.25.1**. The pnpm binary appears to be self-managed/shimmed (`.vite-plus`-style). Harmless for the probe; re-check the active version in CI before pinning behaviors to it.

Resolved dependency versions (exact, via `pnpm list --depth 0`):

```
@astrojs/mdx      8.1.6            unified       11.0.5
@cordisjs/cli     5.0.0-rc.0       remark-parse  11.0.0
astro             7.4.14           remark-mdx    3.1.1
cordis            4.0.0-rc.14      zod           4.6.7
```

Astro 7's bundler is **rolldown-vite**: `vite@8.4.1` + `rolldown@1.3.4` (confirmed from stack traces and `node_modules/.pnpm` layout). Node 24 is inside `@cordisjs/cli`'s declared engines (`^20.0.0 || >=22.0.0`).

Isolation: every shell command exported `TMPDIR`, `NODE_COMPILE_CACHE`, `BUN_RUNTIME_TRANSPILER_CACHE_PATH` into `probe-01/.tmp|/.node-cache|/.bun-cache` (plus `XDG_CACHE_HOME`), and pnpm used a local store (`--store-dir .pnpm-store`) so no artifacts landed outside the probe workspace.

---

## 2. Probe A — cordis 4 RC lifecycle & error handling: PASS

### 2.1 Real API surface (read from installed `.d.ts` + runtime, verified live)

- `cordis@4.0.0-rc.14` and `@cordisjs/cli@5.0.0-rc.0` are **pure ESM** (`type: module`, code in `lib/`, not `dist/`). Both import their own `.d.ts` internals with **`.ts` extension specifiers** (`import { Input } from './parser.ts'`).
- **There is no `ctx.start()` / `ctx.stop()` in cordis 4 RC.** The lifecycle primitive is the **Fiber**:
  - `new Context()` → root fiber is **ACTIVE immediately** (`ctx.fiber.state === 2`; `FiberState` is a `const enum`: PENDING=0, LOADING=1, ACTIVE=2, FAILED=3, DISPOSED=4, UNLOADING=5).
  - Lifecycle = `ctx.effect(acquire → disposer)` pairs; teardown = `await ctx.fiber.dispose()`.
  - ⚠️ **`fiber.state` is NOT a disposal signal**: after `await ctx.fiber.dispose()` on a root fiber, `state` still reads `2` (ACTIVE). Verify disposal by effects/behavior, not by state.
- Custom `Service`: `class X extends Service { constructor(ctx) { super(ctx, 'name') } }` — the base constructor immediately calls `ctx.reflect.provide(name, this)`, so the service is on the context right away. **No `start()`/`stop()` service hooks exist**; express lifecycle as an `ctx.effect` acquire/dispose pair inside the constructor.
- ⚠️ **Service properties are per-access traceable wrappers**: `ctx['std:cli'] !== cli` (the raw instance) on every access, and each access returns a *fresh* wrapper (`stableAcrossAccesses=false`; `constructor.name === 'Cli'`; `instanceof` held in the final run but must not be relied on). Never use `===`/`instanceof` against context service properties — use the instance reference or behavior.
- `ctx.std.cli` is the documented namespace accessor for `ctx['std:cli']` (cordis augments `interface Context { 'std:cli': Cli }`). Both resolve to Cli-shaped service objects with working `.execute`.

### 2.2 `@cordisjs/cli@5.0.0-rc.0` API (exact signatures)

From `lib/index.d.ts` + verified behavior:

```ts
class Cli extends Service {
  constructor(ctx: Context, config?: Cli.Config)          // Config: { name?: string }
  command<S>(source: string, desc?: string, config?): Command
  define(name, parse, options?): Disposable
  execute(input: Input, args?: any[], options?: Dict): Promise<string | undefined>
  executeArgv(): Promise<void>
}
namespace Input { class Argv { constructor(input?: string[]) } }  // defaults to process.argv.slice(2)
class CliSyntaxError extends Error { command: string }            // ⚠️ does NOT set .name — err.name stays "Error"
```

- **Programmatic path**: `await cli.execute(new Input.Argv(['build','site.mdx','--theme','dark']))` → returns the action's return string (`"built site.mdx with theme dark"`), **never exits the process**; syntax problems throw `CliSyntaxError` (`"missing arguments: \"file\""`; `"command \"nope\" not found"`). Verified `process.exitCode` untouched after errors.
- **`executeArgv()` calls `process.exit(1)` on any error** — verified in a child process: `node probe-a-child.ts nope` → exit code **1**, stderr `Error: command "nope" not found\n\nFor more information, try '--help'.` (Note: the `Usage:` block only appears for *resolvable* commands; unknown commands get error + `--help` hint only). Success path: prints output, exits 0.
- The `Cli` **constructor auto-runs `executeArgv()` only when `ctx[Symbol.for('cordis.entry')]` is set** (loader entry apps). In programmatic use (no loader), constructing `Cli` is side-effect-free → safe to embed.
- **Commands are registered as effects**: `Command` constructor uses `ctx.effect(...)` to push into the Cli command list; after `fiber.dispose()` the command no longer resolves (`"command \"build\" not found"`). Same effect machinery governs `.option()`, `.alias()`, `define()`.
- ⚠️ **Koishi-style inline options are NOT supported in `command()` source**: `command('legacy <file> --theme <name>')` silently parses `<name>` as a required *positional* argument and `--theme` becomes an unknown option (`CliSyntaxError: unknown option: "theme"`). Declaring options inline looks like it works and fails at invocation — **always use `.option('--theme <name>')` chains**.
- `@cordisjs/loader` is an *optional* peer dep and was NOT auto-installed by pnpm — core + cli programmatic use needs nothing else.

### 2.3 Effect disposal on both exit paths (the ticket's core question)

`scenario()` in `probe-a/probe-a.ts` ran two fresh contexts, one executing successfully (`help`), one throwing (`CliSyntaxError`), both then calling `await ctx.fiber.dispose()` (the cordis-4 replacement for `ctx.stop()`; a `try { ... } finally { await ctx.fiber.dispose() }` shape works identically):

```
PASS NORMAL path: effect disposed via fiber.dispose() :: ["acquire","dispose"]
PASS ERROR path: effect disposed via fiber.dispose()  :: ["acquire","dispose"]
```

Dispose callbacks run LIFO, support async disposers (Disposable/AsyncDisposable types). The main context also verified theme-service + command disposal after dispose (`["theme:start","theme:stop"]`; build command gone).

### 2.4 Node 24 native TS stripping

`probe-a/probe-a.ts` ran with **plain `node probe-a/probe-a.ts`** — no flag, no tsx. Type stripping is stable-by-default on Node 24; ESM imports of cordis/cli resolved via package exports/main. Cold start (`performance.now()` from process start to imports-ready): **125 ms / 268 ms / 109 ms across three runs** (run-to-run variance; full probe wall time 0.275–0.47 s). Child `.ts` processes spawned the same way.

**Probe A verdict: PASS — 21/21 assertions, exit code 0.**

---

## 3. Probe B — Safe MDX AST gate: PASS

Reference implementation: `probe-b/gate.mjs` (unified 11.0.5 + remark-parse 11.0.0 + remark-mdx 3.1.1 + zod 4.6.7, all vanilla ESM, hand-rolled AST walker — no extra deps).

### 3.1 Zero-JS-execution proven by tripwires

- `import { exit } from "node:process"; exit(99);` → remark-mdx produces a **`parse-error`** (bare statements are invalid in MDX front-matter position; only import/export parse as `mdxjsEsm`) — deterministically rejected, nothing executed.
- `import Foo from './x'` → parsed as `mdxjsEsm` → structurally rejected (`mdx-esm-forbidden`), not executed.
- `{ process.exit(99) }` → `mdx-expression-forbidden`, not executed.
- Probe exited 0 — no tripwire ever fired. The `unified().use(remarkParse).use(remarkMdx).parse(src)` pipeline never evaluates JS.

### 3.2 Positive case

`<Callout tone="verdict">**Bold** text</Callout>` + `<KpiGrid items={[{ label: "Budget", value: "0 B" }, { label: 'Uptime', value: "99.9%" }]} />`:

- Both parse as `mdxJsxFlowElement` nodes (exactly `['Callout','KpiGrid']`).
- Static literal extraction from ESTree: attribute value `.data.estree.body[0].expression` → recursive literal extraction (`Literal`/`ObjectExpression`/`ArrayExpression`/identifier `undefined`/unary ±) → `[{label:"Budget",value:"0 B"},{label:"Uptime",value:"99.9%"}]` — exact match, then Zod-validated (`KpiGridSchema`, `CalloutSchema`).

### 3.3 Negative cases (deterministic, structured errors)

Every error is `{ code, message, tag?, position }` with `position` in **unist form** (`{start:{line,column,offset}, end:{…}}`) — actionable and stable:

| Case | Input | Rejection code |
|---|---|---|
| (i) ESM | `import Foo from './x'` | `mdx-esm-forbidden` |
| (ii) expressions | `{1 + 1}` (text) + `{2 * 3}` (flow) | `mdx-expression-forbidden` ×2 |
| (iii) client directive | `<Callout tone="verdict" client:load>` | `client-directive-forbidden` |
| (iv) non-literal props | `items={getItems()}` (CallExpression) / `tone={process.env.X}` (MemberExpression) | `non-literal-prop` (names the offending node type) |
| (v) unknown tag, strict | `<EvilWidget />`, `strict: true` | `unknown-tag` → `ok:false` |
| (v) unknown tag, non-strict | `<EvilWidget />`, `strict: false` | `ok:true` + warning `unknown-tag-fallback` (fallback *detection*, render still allowed) |

Bonus finding: when a prop fails extraction, the gate also reports the follow-on `schema-violation` (zod v4 messages are adequately actionable, e.g. `items: Invalid input: expected array, received undefined`) — dedupe or suppress as desired in ticket 02.

**Probe B verdict: PASS — 21/21 assertions, exit code 0, wall 0.234 s.**

---

## 4. Probe C — astro 7.4.14 programmatic build, external MDX, single file: PASS

Final evidence (`node build.mjs`, full log in `.tmp/build8.log`):

```
PASS build() completed in 378 ms
DIST INVENTORY :: [{"path":"index.html","size":2035}]
PASS dist is single-file :: ["index.html"]
HTML SIZE :: 2035 bytes
PASS zero <script src=...>          PASS zero <link rel=stylesheet>
PASS zero client:* directives       PASS zero /_astro/*.js references
PASS zero external asset references
PASS inline <style> present         PASS style contains --color-background
PASS style contains light-dark()    PASS style contains color-scheme
PASS inline script present          PASS inline script contains data-lang toggle
PASS Callout rendered (data-tone="verdict")
PASS Callout slot content rendered
PASS KpiGrid rendered (kpi-label/kpi-value)
PASS KpiGrid items rendered
PASS image inlined as data: URI or inline <svg> :: data:image/svg+xml;base64,PHN2ZyB4b...
PASS no un-inlined image asset references
PROBE-C: ALL PASS (build 378 ms, html 2035 bytes)
```

The rendered HTML contains: inlined `<style>` (`:root{color-scheme:light dark;--color-background:light-dark(#fff,#101418);…}` — tokens defined inline per user-approved assumption; no DESIGN.md exists in the workspace), the inline `[data-lang]` toggle `<script>`, `<aside class="callout" data-tone="verdict">` with slot content, `.kpi-grid` with both KPIs, and both images as `data:` URIs — **from an external `.mdx` with zero import statements, components injected purely via `<Doc.Content components={{ Callout, KpiGrid }} />`**.

### 4.1 Exact constraints & gotchas discovered (each cost one real build — keep for ticket 04)

1. **`integrations: [mdx()]` is mandatory in programmatic `build()` config.** Installing `@astrojs/mdx` is not enough; without registering the integration, `.mdx` reaches rolldown's JS parser → `[PARSE_ERROR] Invalid Character ' '` on the first `#` heading. This was the root cause of the first two failed builds.
2. **Astro 7 = rolldown-vite** (`vite@8.4.1`, `rolldown@1.3.4`). `@astrojs/mdx@8.1.6`'s vite plugin: `transform: { filter: { id: /\.mdx$/ } }`, `resolveId: { filter: { id: /^[^/]/ } }` handling relative imports from inside `.mdx` files. Post-process plugin filters on `/\.mdx$/` too — the module id **must end in `.mdx` and should be a real file path**.
3. **External-`.mdx` injection mechanism (cleanest verified)**: page imports the stable specifier `virtual:external-doc/sample.mdx`; a `resolveId` hook maps it to the **real absolute path outside root** (`external-input/sample.mdx`). The module id then behaves exactly like a real file for the entire mdx pipeline, including the mdx file's own relative imports. Reference implementation: `virtual-mdx-plugin.mjs` (~30 lines). Caveat: the scheme-shaped virtual id *itself* was never retried once the integration was registered (the initial failure was the missing integration, not the id shape); real-path resolution is the verified-clean pattern regardless.
4. **Images are the hard part — three mechanisms verified insufficient, one verified working**:
   - ❌ `vite.build.assetsInlineLimit: ∞` — ignored for md/mdx images. Astro reads `assetsInlineLimit` only for its own CSS/script inlining; images bypass vite's inline decision.
   - ❌ `passthroughImageService()` — stops sharp conversion (no webp) but images still emit as `/_astro/*` files.
   - ❌ Exporting an `ImageMetadata`-shaped object (`{src, width, height, format}`) from a virtual asset module — astro's static build routes *every* non-remote image through `resolveStaticImage` and **re-emits it as a file** whose name derives from the service's `propertiesToHash` (the noop service hashes `["src"]` → literal `dist/data:image/<hash>` files). Also observed: a plain `string` src fails `MissingImageDimension` validation (remote-image CLS guard).
     - Key internals (astro 7.4.14): `isRemoteImage(src) === (typeof src === "string")`; `isESMImportedImage(src) === (typeof src === "object")`; noop passthrough = `astro/dist/assets/services/noop.js`; emission gate in `astro/dist/assets/internal.js`.
   - ✅ **Working: preprocess in `load()`** — rewrite `![alt](./x.ext)` to `<img src="data:<mime>;base64,…" alt="…">` JSX *before any transform runs* (a `load` hook is guaranteed ahead of `@astrojs/mdx`'s transform; enforce order between plugins is not). JSX `<img>` with a literal string src never enters astro's image pipeline. Both SVG and PNG land in the HTML as `data:` URIs; `dist` stays single-file. Reference: `load()` in `virtual-mdx-plugin.mjs` (`ponytail:` ceiling — title attribute and jpeg/webp dimension handling not needed here).
5. **Zero-import `<Content components={…} />` verified**: `import * as Doc from 'virtual:external-doc/sample.mdx'` + `<Doc.Content components={{ Callout, KpiGrid }} />` renders both Astro components inside MDX with **zero import statements in the `.mdx`**.
6. `build: { inlineStylesheets: 'always' }` + `is:inline` script + no `client:*` + no `public/` dir ⇒ `dist/` contains **exactly one file** (`index.html`, 2035 bytes).
7. Timing: warm builds 378–729 ms on M1 — cheap enough for per-report builds.

**Probe C verdict: PASS — 20/20 assertions, exit code 0.**

---

## 5. Probe D — astro 7.4.14 programmatic `dev()` lifecycle: PASS

Full evidence (`node dev.mjs`, log `.tmp/dev1.log`):

```
SERVER KEYS :: address,resolvedUrls,watcher,handle,stop
PASS dev() started in 85 ms on 127.0.0.1:64563
PASS ephemeral port assigned :: 64563
PASS HTTP 200 :: 200
PASS rendered Callout in dev HTML
PASS rendered KpiGrid in dev HTML
PASS first-page fetch took 1048 ms, 5237 bytes
PASS server.stop() resolved
PASS port closed after stop() :: ECONNREFUSED
PROBE-D: ALL PASS
```

- `dev({ root, integrations:[mdx()], server:{ port: 0, host: '127.0.0.1' }, vite:{…} })` resolves the ephemeral port at **`server.address.port`** (returned object keys: `address, resolvedUrls, watcher, handle, stop`).
- Same virtual-mdx plugin works unchanged in dev; the external `.mdx` renders with both components (5237-byte dev HTML includes `data-tone="verdict"` and `kpi-value`).
- First-page fetch = 1048 ms (on-demand compile; subsequent requests would be faster — not measured, out of scope).
- `await server.stop()` resolves; an immediate fresh `fetch` fails with **ECONNREFUSED** — the port is provably closed; the probe process exited 0 with no lingering event-loop handles (the 5 s "still alive" guard never fired).

**Probe D verdict: PASS — 8/8 assertions, exit code 0.**

---

## 6. Teardown verification (mandatory)

Executed after Probe D:

```
pgrep -fl 'astro|vite'        → no matches (exit 1)
lsof -iTCP:64563 -P -n        → empty (port free)
lsof -iTCP -sTCP:LISTEN -P -n → only pre-existing unrelated system services
                                (figma agent, rapportd, PicList, ControlCenter, Orca,
                                harness buns, and a pre-existing system node :7265
                                owned by session infrastructure — none astro/vite,
                                none from probe-01)
```

**No stray astro/vite processes; no bound probe ports; dev server torn down cleanly.**

---

## 7. Actionable design constraints for Tickets 02 / 03 / 04

### Ticket 04 (Astro single-file report build/orchestration)
1. Register the mdx integration explicitly: `build({ integrations: [mdx()], … })` — install alone does nothing (§4.1-1).
2. Reuse `virtual-mdx-plugin.mjs` as the external-content loader: stable `virtual:external-doc/<name>.mdx` specifier → real absolute path outside root via `resolveId` (§4.1-3).
3. **Never rely on `assetsInlineLimit`, `passthroughImageService`, or ImageMetadata-shaped exports for image inlining** — all three verified insufficient. Use the `load()`-time `![…](…)` → data-URI `<img>` rewrite (§4.1-4); it is order-proof and pipeline-proof.
4. Single-file recipe: `build:{ inlineStylesheets:'always' }` + `is:inline` scripts + no `client:*` + no `public/` + image preprocessing → `dist/` = exactly one `index.html`. Assert `files == ['index.html']` in CI.
5. Expect ~0.4 s per warm build (M1); `dev()` boots in ~85 ms with `server:{port:0}` and resolves the port at `server.address.port`.
6. `stop()` closes the port synchronously-observable (ECONNREFUSED on immediate refetch) — safe to assert teardown in tests.
7. Astro 7 runs on rolldown-vite (vite 8 / rolldown 1.3.4): plugin ecosystem behavior may differ from vite 5/6 lore; verify vite plugins against rolldown's hook-object filter semantics.

### Ticket 02 (Safe MDX gate/generation)
1. Adopt `probe-b/gate.mjs` semantics: parse-only (`unified + remark-parse + remark-mdx`), structured errors `{code,message,tag,position}`; whitelist Callout/KpiGrid + Zod schemas; ESTree literal extraction for props.
2. Error `position` is unist-shaped (`{start:{line,column,offset}}`) — normalize before rendering to users.
3. `strict:false` = unknown-tag *detection* (warning + allow fallback render); keep `strict:true` as the default for unattended builds.
4. remark-mdx already rejects bare JS statements as parse errors; imports parse but must be structurally rejected. Zero-execution is structural (tripwire-proven) — no sandbox needed at gate level.
5. Components arrive solely via the `components` prop catalog (zero imports in `.mdx`) — matches Probe C's rendering path, so gate and renderer agree on the same document shape.

### Ticket 03 (cordis CLI/orchestration)
1. Lifecycle: `ctx.effect(acquire→dispose)` + `await ctx.fiber.dispose()` in `finally`; **no** `ctx.start()/stop()`; **do not** assert on `fiber.state` post-dispose (stays ACTIVE=2 on root fibers).
2. Programmatic execution: `await cli.execute(new Input.Argv(argv))` — returns string output, throws `CliSyntaxError` on syntax errors, never exits. Reserve `executeArgv()` for real CLI entrypoints (it `process.exit(1)`s on error).
3. Detect syntax errors via `instanceof CliSyntaxError` — `err.name` stays `'Error'` (upstream doesn't set it).
4. Declare options with `.option('--theme <name>')` chains; inline `--theme <name>` in `command('…')` source silently becomes a positional argument.
5. Never compare service properties by identity/instanceof (per-access traceable wrappers); keep the instance reference.
6. `Cli` construction is side-effect-free outside a loader entry (`Symbol.for('cordis.entry')`) — safe to embed in a build orchestrator.
7. Cold start ~0.1–0.3 s to ready, full lifecycle probe wall ~0.3 s (M1) — negligible orchestrator overhead.

---

## 8. Assumptions & notes

- **No DESIGN.md exists** in the workspace (verified empty/absent). CSS tokens were defined inline per the task spec and **user-approved**: `color-scheme: light dark; --color-background: light-dark(#ffffff,#101418); --color-foreground: light-dark(#1a1c1e,#e6e8eb); --color-accent: light-dark(#5b8def,#7aa2ff)`. Built HTML minifies colors (`#fff`) — the assertion matches `--color-background`/`light-dark(` presence, not exact literals.
- Context7/official docs were not consulted: this probe targets future/RC versions (astro 7.4.14, cordis 4.0.0-rc.14) whose documented behavior is exactly what needed empirical establishment; installed `.d.ts`/source was inspected as authorized by the task ("inspect installed .d.ts if needed") and is the ground truth.
- `@astrojs/mdx` was installed at latest (8.1.6) — the version compatible with astro 7.4.14; exact-pinning guidance for ticket 04: `astro@7.4.14` + `@astrojs/mdx@8.1.6`.
- The `pnpm -v` 11.24.0/12.25.1 discrepancy is recorded, not resolved (§1).

## 9. Artifacts (all inside `probe-01`)

```
probe-a/probe-a.ts            cordis lifecycle probe (Node 24 type stripping)
probe-a/probe-a-child.ts      executeArgv() exit-behavior child
probe-a/probe-a-diag.mjs      dispose bisect (bare/+Service/+Cli/+command)
probe-b/gate.mjs              Safe MDX gate module (reference impl)
probe-b/run-b.mjs             gate self-check runner
virtual-mdx-plugin.mjs        astro external-mdx + image-inline vite plugin (reference impl)
astro-app/                    astro root (index.astro, Callout.astro, KpiGrid.astro, dist/index.html)
external-input/               sample.mdx (zero imports) + diagram.svg + dot.png
build.mjs / dev.mjs           programmatic build()/dev() probes with self-assertions
.tmp/build*.log, .tmp/dev1.log  raw evidence logs
```

Raw logs are retained for the parent agent's inspection. `$RUN_TMP` teardown is left to the parent as instructed.
