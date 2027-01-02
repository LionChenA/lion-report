import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { verifyAssetDirectoryAllowlist } from "../../src/core/assets/allowlist.ts";
import {
  computeAssetDirectoryHash,
  deriveAssetOwnershipState,
  formatAssetsProvenanceMeta,
  loadProjectAssetLockfile,
} from "../../src/core/assets/lock-state.ts";
import { satisfiesSemverRange, verifyEngineCompatibility } from "../../src/core/assets/semver.ts";
import { LionReportError } from "../../src/core/errors.ts";
import { injectViteWorkbenchHtml } from "../../src/vite/workbench.ts";
import {
  canonicalizeBcp47,
  getLocalesDirectory,
  loadLocaleDictionary,
  resolveUiLang,
  translate,
} from "../../src/core/i18n/index.ts";
import {
  createKatexMathRenderer,
  createKatexSyntaxExtension,
  loadInlinedKatexStylesheet,
} from "../../src/core/plugins/katex.ts";
import {
  CORE_STORAGE_LEDGER_DESCRIPTORS,
  TRANSITIONAL_M2_PACKAGES,
} from "../../src/core/plugins/ledger-metadata.ts";
import {
  CURATED_SHIKI_MODULE_IDS,
  SHIKI_DUAL_THEME_CSS,
  createShikiCodeBlockRenderer,
} from "../../src/core/plugins/shiki.ts";
import {
  computeCspScriptSha256,
  resolveAndBundleActiveBehaviors,
} from "../../src/core/render/behaviors.ts";
import {
  deriveComponentHostTag,
  findDisallowedCssUrlsInValue,
  mergeAndOptimizeStylesheets,
  scopeComponentStylesheet,
  verifyStylesheetSecurity,
} from "../../src/core/render/css-scope.ts";
import {
  assembleSingleFileHtml,
  buildMandatoryCspPolicy,
} from "../../src/core/render/html-document.ts";
import {
  createLockedLiquidEngine,
  normalizePropsForLiquid,
  parseLiquidTemplate,
  renderComponentLiquidSync,
  renderTemplateLayoutLiquidSync,
} from "../../src/core/render/liquid.ts";

const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));

describe("M2-A · BCP-47 i18n & locale dictionaries", () => {
  it("enforces exact key parity between locales/en.json and locales/zh.json", () => {
    const localesDir = getLocalesDirectory();
    const enRaw = JSON.parse(readFileSync(join(localesDir, "en.json"), "utf8")) as Record<
      string,
      string
    >;
    const zhRaw = JSON.parse(readFileSync(join(localesDir, "zh.json"), "utf8")) as Record<
      string,
      string
    >;
    expect(Object.keys(enRaw).sort()).toEqual(Object.keys(zhRaw).sort());
  });

  it("canonicalizes valid BCP-47 tags and throws lang-invalid (exit 2) on malformed tags", () => {
    expect(canonicalizeBcp47("zh-cn")).toBe("zh-CN");
    expect(canonicalizeBcp47("EN-us")).toBe("en-US");
    expect(canonicalizeBcp47("ja")).toBe("ja");

    expect(() => canonicalizeBcp47("")).toThrowError(LionReportError);
    try {
      canonicalizeBcp47("not_a_bcp47_tag!!!");
    } catch (err) {
      expect(err).toBeInstanceOf(LionReportError);
      expect((err as LionReportError).code).toBe("lang-invalid");
      expect((err as LionReportError).exitCode).toBe(2);
    }
  });

  it("falls back exact -> primary subtag -> en and keeps UI lang isolated", () => {
    const zhTw = loadLocaleDictionary("zh-TW");
    expect(translate(zhTw, "toc.title")).toBe("目录");

    const jaFallback = loadLocaleDictionary("ja-JP");
    expect(translate(jaFallback, "toc.title")).toBe("Contents");

    expect(resolveUiLang({ cliUiLang: "zh-CN", envUiLang: "en", userPrefUiLang: "en" })).toBe(
      "zh-CN",
    );
    expect(resolveUiLang({})).toBe("en");
  });
});

describe("M2-A · Asset allowlist, SemVer engines & lock.json 4-state provenance", () => {
  it("ignores .DS_Store/Thumbs.db while rejecting .js, subdirs, or missing required files", () => {
    const tmp = mkdtempSync(join(tmpdir(), "lr-m2a-allow-"));
    try {
      writeFileSync(join(tmp, "manifest.json"), "{}");
      writeFileSync(join(tmp, "template.liquid"), "<lr-x></lr-x>");
      writeFileSync(join(tmp, "schema.json"), "{}");
      writeFileSync(join(tmp, ".DS_Store"), "macos-junk");

      expect(verifyAssetDirectoryAllowlist(tmp, "component")).toEqual([
        "manifest.json",
        "schema.json",
        "template.liquid",
      ]);

      writeFileSync(join(tmp, "evil.js"), "alert(1)");
      expect(() => verifyAssetDirectoryAllowlist(tmp, "component")).toThrowError(
        /Disallowed file "evil\.js"/,
      );
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("evaluates 0.x SemVer caret ranges and --ignore-engines downgrade", () => {
    expect(satisfiesSemverRange("0.1.0", "^0.1.0")).toBe(true);
    expect(satisfiesSemverRange("0.1.9", "^0.1.0")).toBe(true);
    expect(satisfiesSemverRange("0.2.0", "^0.1.0")).toBe(false);
    expect(satisfiesSemverRange("0.1.0", ">=0.1.0 <0.2.0")).toBe(true);

    expect(() =>
      verifyEngineCompatibility({
        label: "@acme/card",
        engines: { lionReport: ">=0.2.0", tokenContract: "0.1" },
        currentVersion: "0.1.0",
      }),
    ).toThrowError(LionReportError);

    const warnings = verifyEngineCompatibility({
      label: "@acme/card",
      engines: { lionReport: ">=0.2.0", tokenContract: "0.1" },
      currentVersion: "0.1.0",
      ignoreEngines: true,
    });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.severity).toBe("warning");
    expect(warnings[0]?.code).toBe("engine-version-mismatch");
  });

  it("derives synced / customized (+local) / local / builtin states from timestamp-free lock.json", () => {
    const tmp = mkdtempSync(join(tmpdir(), "lr-m2a-lock-"));
    try {
      const compDir = join(tmp, ".lion-report", "components", "@acme", "card");
      mkdirSync(compDir, { recursive: true });
      writeFileSync(join(compDir, "manifest.json"), '{"id":"@acme/card"}');
      writeFileSync(join(compDir, "template.liquid"), "<div>ok</div>");
      const initial = computeAssetDirectoryHash(compDir);

      writeFileSync(
        join(tmp, ".lion-report", "lock.json"),
        JSON.stringify({
          schemaVersion: "0.1",
          assets: {
            "@acme/card": {
              kind: "component",
              version: "0.1.0",
              source: "acme/repo/card#main",
              integrity: initial.integrity,
            },
          },
        }),
      );

      const lock = loadProjectAssetLockfile(join(tmp, ".lion-report"));
      expect(
        deriveAssetOwnershipState({
          assetId: "@acme/card",
          dirPath: compDir,
          isBuiltin: false,
          lockfile: lock,
        }).state,
      ).toBe("synced");

      // Local edit transitions `synced` -> `customized` and appends `+local` to `<meta>` provenance
      writeFileSync(join(compDir, "template.liquid"), "<div>customized</div>");
      const afterEdit = deriveAssetOwnershipState({
        assetId: "@acme/card",
        dirPath: compDir,
        isBuiltin: false,
        lockfile: lock,
      });
      expect(afterEdit.state).toBe("customized");

      const meta = formatAssetsProvenanceMeta([
        { kind: "component", id: "@acme/card", version: "0.1.0", state: afterEdit.state },
        { kind: "theme", id: "@lion-report/editorial", version: "0.1.0", state: "builtin" },
      ]);
      expect(meta).toBe("theme=@lion-report/editorial@0.1.0;component=@acme/card@0.1.0+local");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("M2-A · Locked 4-point LiquidJS sandbox & optional prop normalization", () => {
  const engine = createLockedLiquidEngine();

  it("escapes user props by default, strips | raw filter, and hard-rejects forbidden tags", () => {
    const schema = {
      type: "object",
      properties: {
        title: { type: "string" },
        subtitle: { type: "string" },
      },
      required: ["title"],
    };
    const normalized = normalizePropsForLiquid({ title: "<script>alert(1)</script>" }, schema);
    expect(normalized).toEqual({ title: "<script>alert(1)</script>", subtitle: null });

    const html = renderComponentLiquidSync({
      engine,
      templateSource:
        "<lr-callout><h3>{{ title }}</h3>{% if subtitle %}<p>{{ subtitle }}</p>{% endif %}{% slot %}</lr-callout>",
      normalizedProps: normalized,
      trustedSlotHtml: "<p>Trusted <strong>Markdown</strong> slot</p>",
    });
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("<p>Trusted <strong>Markdown</strong> slot</p>");
    expect(html).not.toContain("<p></p>");

    // Forbidden tags fail at parse time
    for (const tag of [
      "{% raw %}<b>x</b>{% endraw %}",
      '{% include "other.liquid" %}',
      '{% render "other" %}',
      '{% layout "base" %}',
    ]) {
      expect(() => parseLiquidTemplate(engine, tag)).toThrowError(LionReportError);
    }

    // Built-in `| raw` filter MUST be stripped so `outputEscape: "escape"` cannot be bypassed
    expect(() =>
      renderComponentLiquidSync({
        engine,
        templateSource: "<div>{{ title | raw }}</div>",
        normalizedProps: normalized,
      }),
    ).toThrowError(LionReportError);

    // Undeclared variable typo MUST fail under `strictVariables: true`
    expect(() =>
      renderComponentLiquidSync({
        engine,
        templateSource: "<div>{{ titl }}</div>",
        normalizedProps: normalized,
      }),
    ).toThrowError(LionReportError);
  });

  it("renders deterministic UTC date filter and layout {% region %} tags", () => {
    const out = renderTemplateLayoutLiquidSync({
      engine,
      layoutSource:
        '<main data-date="{{ date | date: "%Y-%m-%d" }}">{% region header %}{% region content %}</main>',
      contextVars: { date: "2026-12-15T23:30:00Z" },
      trustedRegions: { header: "<header>H</header>", content: "<article>Body</article>" },
    });
    expect(out).toBe(
      '<main data-date="2026-12-15"><header>H</header><article>Body</article></main>',
    );
  });
});

describe("M2-A/C · Lightning CSS security scan & Light DOM <lr-*> auto-scoping", () => {
  it("derives deterministic host tags, lowers CSS Nesting, scopes :host/@container, and recursively blocks :is(html)/:where(:root)", () => {
    expect(deriveComponentHostTag("@lion-report/kpi-grid")).toBe("lr-kpi-grid");
    expect(deriveComponentHostTag("@acme/status-pill")).toBe("lr-acme-status-pill");

    const scoped = scopeComponentStylesheet({
      css: `
        :host { container-type: inline-size; }
        :host(.compact) .grid { gap: 0.5rem; & .item { font-weight: 600; } }
        @container (min-width: 30rem) { .grid { grid-template-columns: repeat(2, 1fr); } }
        @keyframes pulse { from { opacity: 0.5; } to { opacity: 1; } }
      `,
      hostTag: "lr-kpi-grid",
      componentKind: "block",
    });

    expect(scoped).toContain("lr-kpi-grid { display: block; }");
    expect(scoped).toMatch(/lr-kpi-grid\s*\{\s*container-type:\s*inline-size;\s*\}/);
    expect(scoped).toContain("lr-kpi-grid.compact .grid");
    expect(scoped).toContain("lr-kpi-grid.compact .grid .item");
    expect(scoped).toMatch(/@container \(width >= 30rem\)\s*\{\s*lr-kpi-grid \.grid/);
    expect(scoped).toMatch(/from\s*\{\s*opacity:\s*\.?5;\s*\}/);
    expect(scoped).not.toContain("lr-kpi-grid from");

    for (const forbiddenSelector of [
      ":root { --color-primary: red; }",
      ":is(h1, html) { margin: 0; }",
      ":where(:root) .x { color: red; }",
      ":not(body) { padding: 0; }",
    ]) {
      expect(() =>
        scopeComponentStylesheet({
          css: forbiddenSelector,
          hostTag: "lr-callout",
          componentKind: "block",
        }),
      ).toThrowError(LionReportError);
    }

    expect(() =>
      verifyStylesheetSecurity('@import url("https://evil.example/a.css");'),
    ).toThrowError(LionReportError);

    expect(findDisallowedCssUrlsInValue("url(#lr-svg-0-clip)")).toEqual([]);
    expect(findDisallowedCssUrlsInValue("url(https://evil.example/track.png)")).toEqual([
      "https://evil.example/track.png",
    ]);
  });

  it("minifies via lightningcss and runs StyleOptimizer hooks in deterministic priority order", async () => {
    const merged = await mergeAndOptimizeStylesheets(
      ["a { color: red; }", "b { color: blue; }"],
      [
        { id: "step-a", priority: 5, optimize: (css) => `${css}/*a*/` },
        { id: "step-b", priority: 10, optimize: (css) => `${css}/*b*/` },
      ],
    );
    expect(merged).toBe("a{color:red}b{color:#00f}/*a*//*b*/");
  });
});

describe("M2-A · Built-in Shiki, KaTeX, L1 behaviors, CSP HTML & Plugin Storage Ledger", () => {
  it("claims 100% of root production dependencies in CORE_STORAGE_LEDGER_DESCRIPTORS", () => {
    const pkgJson = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")) as {
      readonly dependencies: Readonly<Record<string, string>>;
    };
    const claimed = new Set(CORE_STORAGE_LEDGER_DESCRIPTORS.flatMap((desc) => desc.ownedPackages));
    const unclaimed = Object.keys(pkgJson.dependencies).filter(
      (dep) => !claimed.has(dep) && !TRANSITIONAL_M2_PACKAGES.has(dep),
    );
    expect(unclaimed).toEqual([]);
  });

  it("supports synchronous 25-lang Shiki checks and lazy dual-theme highlighting", async () => {
    expect(CURATED_SHIKI_MODULE_IDS).toHaveLength(24); // 24 distinct precompiled modules covering 25 curated names (bash + shell -> shellscript)
    const renderer = createShikiCodeBlockRenderer();
    expect(renderer.supportsLanguage?.("ts")).toBe(true);
    expect(renderer.supportsLanguage?.("bash")).toBe(true);
    expect(renderer.supportsLanguage?.("shell")).toBe(true);
    expect(renderer.supportsLanguage?.("regex")).toBe(true);
    expect(renderer.supportsLanguage?.("cobol")).toBe(false);

    const tsOut = await renderer.render({
      code: "const x: number = 42;",
      lang: "ts",
      documentLang: "en",
      copyLabel: "Copy code",
      copiedLabel: "Copied",
      blockIndex: 0,
    });
    expect(tsOut?.html).toContain('class="shiki');
    expect(tsOut?.html).toContain("--shiki-dark:");
    expect(tsOut?.html).toContain('data-lr-behavior="copy-code"');

    const unlistedOut = await renderer.render({
      code: "IDENTIFICATION DIVISION.",
      lang: "cobol",
      documentLang: "en",
      copyLabel: "Copy code",
      copiedLabel: "Copied",
      blockIndex: 1,
    });
    expect(unlistedOut?.diagnostics?.[0]?.code).toBe("shiki-lang-unlisted");
    expect(unlistedOut?.html).toContain("IDENTIFICATION DIVISION.");
  });

  it("inlines all 20 KaTeX .woff2 fonts with zero leftover relative font URLs and supports mathml mode", async () => {
    const syntaxExt = createKatexSyntaxExtension();
    expect(syntaxExt.id).toBe("lion-report:builtin-katex-syntax");
    expect(SHIKI_DUAL_THEME_CSS).toContain("@media screen");
    expect(SHIKI_DUAL_THEME_CSS).toContain("data-print-force-light='false'");

    const katexCss = loadInlinedKatexStylesheet();
    expect(() => verifyStylesheetSecurity(katexCss, "katex.min.css")).not.toThrow();
    expect(katexCss).not.toContain("fonts/KaTeX_");
    const woff2Matches = katexCss.match(/data:font\/woff2;base64,/g) ?? [];
    expect(woff2Matches).toHaveLength(20);

    const htmlRenderer = createKatexMathRenderer({ output: "htmlAndMathml" });
    const rendered = await htmlRenderer.render({
      tex: "\\frac{1}{\\sigma\\sqrt{2\\pi}}",
      displayMode: true,
      nodeIndex: 0,
    });
    expect(rendered.html).toContain("katex-mathml");
    expect(rendered.html).toContain("katex-html");

    const mathmlOnly = createKatexMathRenderer({ output: "mathml" });
    const mathmlRendered = await mathmlOnly.render({
      tex: "E = mc^2",
      displayMode: false,
      nodeIndex: 1,
    });
    expect(mathmlRendered.html).toContain("<math");
    expect(mathmlOnly.collectDocumentCss?.()).not.toContain("data:font/woff2");
  });

  it("enforces one-way subset behavior check (emitted <= declared), 0-script output, and exact CSP hashes", () => {
    // Declared `sort-table` (like `<Compare sortable={false}>`) but not emitted -> 0 scripts!
    const zeroScripts = resolveAndBundleActiveBehaviors({
      bodyHtml: "<main><lr-compare><table></table></lr-compare></main>",
      declaredBehaviors: new Set(["sort-table", "theme-toggle"]),
    });
    expect(zeroScripts.activeBehaviors).toEqual([]);
    expect(zeroScripts.scriptTagsHtml).toBe("");
    expect(buildMandatoryCspPolicy({ scriptHashes: zeroScripts.cspScriptHashes })).toContain(
      "script-src 'none';",
    );

    // Emitted `theme-toggle` when declared -> 1 hashed script + matching CSP!
    const withTheme = resolveAndBundleActiveBehaviors({
      bodyHtml: '<header><button data-lr-behavior="theme-toggle">Auto</button></header>',
      declaredBehaviors: new Set(["theme-toggle"]),
    });
    expect(withTheme.activeBehaviors).toEqual(["theme-toggle"]);
    expect(withTheme.cspScriptHashes).toHaveLength(1);

    const fullHtml = assembleSingleFileHtml({
      lang: "en",
      title: "CSP Test",
      assetsProvenance: "template=@lion-report/brief@0.1.0",
      mergedCss: ":root { --color-background: #fff; }",
      bodyInnerHtml: '<header><button data-lr-behavior="theme-toggle">Auto</button></header>',
      behaviorScriptsHtml: withTheme.scriptTagsHtml,
      cspScriptHashes: withTheme.cspScriptHashes,
    });
    expect(fullHtml).toContain('http-equiv="Content-Security-Policy"');
    expect(fullHtml).toContain(withTheme.cspScriptHashes[0] ?? "");

    // Vite workbench HTML transformer widens CSP only in dev HTTP response and injects `uiLang`-localized `workbench.*` labels
    const snap = {
      mode: "product" as const,
      hasProductEntry: true,
      activeTheme: "editorial",
      activeTemplate: "brief",
      activeLang: "en",
      uiLang: "zh-CN",
      availableThemes: ["editorial"],
      availableTemplates: ["brief"],
      availableLangs: ["en", "zh"],
      catalogPrompt: "# Catalog",
      diagnostics: [],
    };
    const devHtml = injectViteWorkbenchHtml(fullHtml, snap);
    expect(devHtml).toContain("connect-src 'self' ws: wss:");
    expect(devHtml).toContain("<lr-dev-workbench");
    expect(devHtml).toContain("lion-report 调试台");
    expect(devHtml).toContain("全景基准指南");
    const devNoUi = injectViteWorkbenchHtml(fullHtml, snap, { includeWorkbenchUi: false });
    expect(devNoUi).toContain("connect-src 'self' ws: wss:");
    expect(devNoUi).not.toContain("<lr-dev-workbench");

    // Undeclared behavior -> `undeclared-behavior` (exit 1)
    expect(() =>
      resolveAndBundleActiveBehaviors({
        bodyHtml: '<div data-lr-behavior="tabs"></div>',
        declaredBehaviors: new Set(["theme-toggle"]),
      }),
    ).toThrowError(LionReportError);

    expect(computeCspScriptSha256("console.log(1)")).toMatch(/^'sha256-[A-Za-z0-9+/=]+'$/);
  });
});
