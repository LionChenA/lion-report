/**
 * Per-Plugin Physical Storage Accounting Metadata (`USS / PSS` + 4 KiB Physical Blocks).
 *
 * Every direct `dependencies` entry in the root `package.json` and every emitted file under `dist/`
 * MUST be partitioned cleanly across `lion-report:kernel` and the built-in units below with zero
 * orphan files and zero overlapping `ownedPaths`.
 */

export type StorageOwnerKind = "kernel" | "builtin-plugin" | "external-plugin";

export interface PluginStorageDescriptor {
  readonly id: string;
  readonly kind: StorageOwnerKind;
  readonly description: string;
  /** Direct root `package.json` `dependencies` package names owned by this unit. */
  readonly ownedPackages: readonly string[];
  /** Non-overlapping repo-relative runtime/asset directories or compiled files attributed to this unit. */
  readonly ownedPaths: readonly string[];
}

export const VITE_TOOLCHAIN_UNIT_ID = "lion-report:vite-toolchain";

export const CORE_STORAGE_LEDGER_DESCRIPTORS: readonly PluginStorageDescriptor[] = [
  {
    id: "lion-report:kernel",
    kind: "kernel",
    description:
      "Cordis 4 micro-kernel, CLI, unified/MDAST Safe MDX gate, 4-point LiquidJS sandbox, Ajv 2020-12 & parse5 Single-File Guard",
    ownedPackages: [
      "cordis",
      "@cordisjs/cli",
      "unified",
      "remark-parse",
      "remark-gfm",
      "remark-frontmatter",
      "remark-mdx",
      "remark-rehype",
      "rehype-stringify",
      "hast-util-to-html",
      "vfile",
      "liquidjs",
      "ajv",
      "parse5",
      "zod",
      "yaml",
    ],
    ownedPaths: [
      "dist/bin",
      "dist/core/index.js",
      "dist/core/index.d.ts",
      "dist/core/types.js",
      "dist/core/types.d.ts",
      "dist/core/errors.js",
      "dist/core/errors.d.ts",
      "dist/core/assets",
      "dist/core/bilingual",
      "dist/core/build",
      "dist/core/catalog",
      "dist/core/config",
      "dist/core/gate",
      "dist/core/guard",
      "dist/core/i18n",
      "dist/core/media",
      "dist/core/render",
      "dist/core/behaviors",
      "dist/core/showcase",
      "dist/core/tokens",
      "dist/core/workspace",
      "dist/core/plugins/types.js",
      "dist/core/plugins/types.d.ts",
      "dist/core/plugins/ledger-metadata.js",
      "dist/core/plugins/ledger-metadata.d.ts",
      "dist/cordis/index.js",
      "dist/cordis/index.d.ts",
      "dist/cordis/service.js",
      "dist/cordis/service.d.ts",
      "dist/cordis/plugin-host.js",
      "dist/cordis/plugin-host.d.ts",
      "dist/cordis/commands.js",
      "dist/cordis/commands.d.ts",
      "dist/cordis/report-handlers.js",
      "dist/cordis/report-handlers.d.ts",
      "dist/cordis/workspace-handlers.js",
      "dist/cordis/workspace-handlers.d.ts",
      "dist/cordis/cli-format.js",
      "dist/cordis/cli-format.d.ts",
      "dist/cordis/plugins/cli-commands.js",
      "dist/cordis/plugins/cli-commands.d.ts",
    ],
  },
  {
    id: "lion-report:builtin-shiki",
    kind: "builtin-plugin",
    description:
      "Lazy pure-JS regex code highlighter (25 curated precompiled languages + dual GitHub light/dark themes)",
    ownedPackages: [
      "@shikijs/core",
      "@shikijs/engine-javascript",
      "@shikijs/langs-precompiled",
      "@shikijs/themes",
    ],
    ownedPaths: [
      "dist/core/plugins/shiki.js",
      "dist/core/plugins/shiki.d.ts",
      "dist/cordis/plugins/builtin-shiki.js",
      "dist/cordis/plugins/builtin-shiki.d.ts",
    ],
  },
  {
    id: "lion-report:builtin-katex",
    kind: "builtin-plugin",
    description:
      "Lazy remark-math + KaTeX math renderer with on-demand 20-woff2 base64 font inlining",
    ownedPackages: ["katex", "remark-math"],
    ownedPaths: [
      "dist/core/plugins/katex.js",
      "dist/core/plugins/katex.d.ts",
      "dist/cordis/plugins/builtin-katex.js",
      "dist/cordis/plugins/builtin-katex.d.ts",
    ],
  },
  {
    id: "lion-report:builtin-assets",
    kind: "builtin-plugin",
    description:
      "Isomorphic pure-data built-in themes (2), templates (2), components (7) and BCP-47 locale dictionaries",
    ownedPackages: [],
    ownedPaths: [
      "assets",
      "locales",
      "dist/core/plugins/builtin-assets.js",
      "dist/core/plugins/builtin-assets.d.ts",
      "dist/cordis/plugins/builtin-assets.js",
      "dist/cordis/plugins/builtin-assets.d.ts",
    ],
  },
  {
    id: VITE_TOOLCHAIN_UNIT_ID,
    kind: "builtin-plugin",
    description:
      "Vite 8 HMR dev server, Shadow DOM <lr-dev-workbench> & Lightning CSS AST scoping/minification toolchain",
    ownedPackages: ["vite", "lightningcss"],
    ownedPaths: [
      "dist/vite",
      "dist/cordis/plugins/dev-workbench.js",
      "dist/cordis/plugins/dev-workbench.d.ts",
    ],
  },
] as const;

/** Transitional M2-A/B Astro exemptions retired in M2-C (strict zero-Astro enforcement). */
export const TRANSITIONAL_M2_PACKAGES: ReadonlySet<string> = new Set();

/**
 * Packages banned as direct dependencies in root `package.json` (`postcss` may exist only as Vite 8's
 * internal transitive dependency inside `lion-report:vite-toolchain`, never directly or in other units).
 */
export const BANNED_DIRECT_ROOT_PACKAGES: ReadonlySet<string> = new Set([
  "postcss",
  "postcss-selector-parser",
  "postcss-value-parser",
]);

/** Packages permanently banned everywhere in the production dependency graph. */
export const BANNED_CORE_PRODUCTION_PACKAGES: ReadonlySet<string> = new Set([
  "astro",
  "@astrojs/mdx",
  "postcss-selector-parser",
  "postcss-value-parser",
  "esbuild",
  "sharp",
  "lightningcss-wasm",
  "shiki",
  "echarts",
  "puppeteer",
  "playwright",
]);

/**
 * Strict package-name allowlist for `.node` N-API bindings inside `lion-report:vite-toolchain`.
 * Every other unit enforces `0` native binary files.
 */
export const VITE_TOOLCHAIN_ALLOWED_NATIVE_PACKAGE_RE =
  /^(?:@rolldown\/binding-[a-z0-9-]+|lightningcss-[a-z0-9-]+|fsevents|napi-windows-process-start-time)$/;
