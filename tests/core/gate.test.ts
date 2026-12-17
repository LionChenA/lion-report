import { describe, expect, it } from "vitest";
import { createBuiltinCatalog } from "../../src/core/catalog/index.ts";
import { runGate } from "../../src/core/gate/index.ts";
import { createKatexSyntaxExtension } from "../../src/core/plugins/katex.ts";
import type { SyntaxExtension } from "../../src/core/plugins/types.ts";

const catalog = createBuiltinCatalog();
const gate = (source: string, syntaxExtensions?: readonly SyntaxExtension[]) =>
  runGate(source, catalog, { syntaxExtensions });
const errorCodes = (source: string) =>
  gate(source)
    .diagnostics.filter((d) => d.severity === "error")
    .map((d) => d.code);
const codeLines = (source: string) => gate(source).diagnostics.map((d) => `${d.code}:${d.line}`);
const KPI = '<KpiGrid items={[{ label: "L", value: "V" }]} />';

describe("safe mdx hard gate", () => {
  it("executes zero user JS (tripwire)", () => {
    const env = globalThis as { __TRIPWIRE?: boolean };
    env.__TRIPWIRE = false;
    const result = gate('import "x"\n\n{alert(1)}\n\n<Callout title={alert(2)}>x</Callout>\n');
    expect(env.__TRIPWIRE).toBe(false);
    expect(result.ok).toBe(false);
    delete env.__TRIPWIRE;
  });

  it("accepts a fully valid document with all 7 primitives, allowlisted HTML, and one media ref", () => {
    const doc = [
      "---",
      "title: T",
      "---",
      "",
      'Intro **text** with <Badge tone="success">shipped</Badge>.',
      "",
      '<Callout tone="caution" title="Heads up">Body **md**.</Callout>',
      "",
      '<KpiGrid columns={3} items={[{ label: "L", value: "V", delta: "+1", tone: "success", note: "n" }]} />',
      "",
      '<Compare caption="C" highlight={2} compact sortable>',
      "",
      "| A | B |",
      "|---|---|",
      "| 1 | 2 |",
      "",
      "</Compare>",
      "",
      '<Timeline items={[{ date: "2026-12-01", title: "T1", status: "done", detail: "d" }]} />',
      "",
      '<Decision title="D" status="approved" date="2026-12-01" owner="me">Because.</Decision>',
      "",
      '<Figure src="./media/a.png" alt="A" caption="c" source="s" width="wide" />',
      "",
      '<details open title="more"><summary>S</summary>hidden</details>',
      "",
    ].join("\n");
    const result = gate(doc);
    expect(result.diagnostics).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.mediaRefs).toHaveLength(1);
    expect(result.mediaRefs[0]?.src).toBe("./media/a.png");
    expect(result.mediaRefs[0]?.kind).toBe("figure");
  });

  it("catches malformed JSX / Acorn syntax errors as structured mdx-syntax-error with 1-indexed line & column", () => {
    const unclosed = gate('---\ntitle: T\n---\n\n<Callout title="broken">no close\n');
    expect(unclosed.ok).toBe(false);
    expect(unclosed.diagnostics[0]?.code).toBe("mdx-syntax-error");
    expect(typeof unclosed.diagnostics[0]?.line).toBe("number");

    const brokenAcorn = gate("Text with {1 + * 2} broken JS expression\n");
    expect(brokenAcorn.ok).toBe(false);
    expect(brokenAcorn.diagnostics[0]?.code).toBe("mdx-syntax-error");
    expect(brokenAcorn.diagnostics[0]?.line).toBe(1);
  });

  it("supports remark-math syntax extension when mounted and treats $...$ braces as MDX expressions when unmounted (features.katex = false)", () => {
    const mathDoc =
      "Euler formula $\\frac{e^{i\\pi} + 1}{2} = 0$ and\n\n$$\n\\sum_{k=1}^{n} k^2\n$$\n";
    // Mounted KaTeX syntax extension: `{i\pi}` inside `$...$` parses as inlineMath / math, NOT mdxTextExpression!
    const withMath = gate(mathDoc, [createKatexSyntaxExtension()]);
    expect(withMath.ok).toBe(true);
    expect(withMath.diagnostics).toEqual([]);

    // Unmounted (features.katex = false): `{i\pi}` is parsed by remark-mdx and rejected!
    const withoutMath = gate(mathDoc, []);
    expect(withoutMath.ok).toBe(false);
    expect(["mdx-expression-forbidden", "mdx-syntax-error"]).toContain(
      withoutMath.diagnostics[0]?.code,
    );
  });

  it("strips frontmatter, keeps 1-indexed lines, never parses YAML braces as expressions", () => {
    const result = gate("---\ntitle: T\ntags: {a: b}\n---\n\n# Raw H1\n\n<Callout></Callout>\n");
    expect(result.diagnostics.map((d) => `${d.code}:${d.line}`)).toEqual([
      "body-h1-warning:6",
      "slot-required:8",
    ]);
  });

  it.each([
    ["mdx-esm-forbidden", 'import X from "x"\n'],
    ["mdx-esm-forbidden", "export const a = 1\n"],
    ["mdx-expression-forbidden", "{1 + 1}\n"],
    ["mdx-expression-forbidden", "hello {name} world\n"],
  ])("hard-fails %s for %s", (code, doc) => {
    expect(errorCodes(doc)).toContain(code);
    expect(gate(doc).ok).toBe(false);
  });

  it("rejects client:* directives on any element", () => {
    expect(codeLines('<Callout client:load tone="info">x</Callout>')).toEqual([
      "client-directive-forbidden:1",
    ]);
    expect(errorCodes("<details client:only>x</details>")).toContain("client-directive-forbidden");
  });

  it("rejects unknown capitalized tags with catalog names and registration hint, no fallback", () => {
    const result = gate("<Widget />\n");
    expect(result.ok).toBe(false);
    expect(result.diagnostics.map((d) => d.code)).toEqual(["unknown-tag"]);
    expect(result.diagnostics[0]?.message).toContain("Callout");
    expect(result.diagnostics[0]?.hint).toContain("defineReportPrimitive");
  });

  it.each([
    "<div>x</div>",
    "<svg><circle /></svg>",
    "<script>alert(1)</script>",
    '<iframe src="x"></iframe>',
  ])("forbids non-allowlisted HTML %s", (doc) =>
    expect(errorCodes(doc)).toContain("html-tag-forbidden"),
  );

  it("allows the L3 allowlist with safe attributes", () => {
    expect(
      gate(
        '<details open title="t" id="d"><summary>S</summary>x <kbd>k</kbd> <mark>m</mark></details>\n',
      ).ok,
    ).toBe(true);
  });

  it.each(['<details onclick="x()">y</details>', '<kbd onmouseover="x">k</kbd>'])(
    "forbids event attributes on %s",
    (doc) => expect(errorCodes(doc)).toContain("event-attr-forbidden"),
  );

  it("classifies attribute faults: unsafe attr vs event handler", () => {
    expect(errorCodes('<details foo="bar">x</details>')).toEqual(["html-attr-forbidden"]);
    expect(errorCodes("<Callout onClick={handler}>x</Callout>")).toEqual(["event-attr-forbidden"]);
  });

  it.each([
    "<Callout title={titleRef}>x</Callout>",
    "<Callout title={makeTitle()}>x</Callout>",
    "<Callout title={`v${x}`}>x</Callout>",
    "<Callout {...rest}>x</Callout>",
    "<Callout title={undefined}>x</Callout>",
    "<Callout title={cfg.title}>x</Callout>",
    "<Callout title={() => 1}>x</Callout>",
    "<Callout title={new Date()}>x</Callout>",
  ])("flags non-literal props: %s", (doc) => expect(errorCodes(doc)).toContain("non-literal-prop"));

  it("extracts JSON literals incl. unary minus and boolean shorthand into schema checks", () => {
    expect(gate('<KpiGrid columns={+3} items={[{ label: "L", value: "V" }]} />').ok).toBe(true);
    expect(errorCodes('<KpiGrid columns={-2} items={[{ label: "L", value: "V" }]} />')).toEqual([
      "schema-violation",
    ]);
    expect(errorCodes("<Callout title>x</Callout>")).toEqual(["schema-violation"]);
  });

  it("emits schema-violation for strict unknown keys", () => {
    const result = gate('<Callout foo="bar">x</Callout>');
    expect(result.diagnostics.map((d) => d.code)).toEqual(["schema-violation"]);
    expect(result.diagnostics[0]?.message).toContain("foo");
  });

  it("suppresses schema-violation for props already failing non-literal-prop or client directives", () => {
    expect(errorCodes('<Figure src={dynamic} alt="A" />')).toEqual(["non-literal-prop"]);
    expect(errorCodes('<Callout title={t} foo="bar">x</Callout>').sort()).toEqual([
      "non-literal-prop",
      "schema-violation",
    ]);
    expect(errorCodes('<Figure client:load src="a.png" alt="A" />')).toEqual([
      "client-directive-forbidden",
    ]);
  });

  it("slot-not-allowed: whitespace children tolerated, text children rejected", () => {
    expect(errorCodes('<KpiGrid items={[{ label: "L", value: "V" }]}>stray</KpiGrid>')).toContain(
      "slot-not-allowed",
    );
    expect(gate('<Timeline items={[{ date: "d", title: "t" }]}>\n</Timeline>').diagnostics).toEqual(
      [],
    );
  });

  it("slot-required: empty or whitespace-only children rejected", () => {
    expect(errorCodes("<Callout></Callout>")).toContain("slot-required");
    expect(errorCodes("<Callout>   </Callout>")).toContain("slot-required");
    expect(errorCodes("<Badge />")).toContain("slot-required");
  });

  it("slot-constraint-violation: Compare needs a direct GFM table, Badge forbids nested elements", () => {
    expect(errorCodes("<Compare>just text</Compare>")).toContain("slot-constraint-violation");
    expect(gate("<Compare>\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n</Compare>").ok).toBe(true);
    expect(errorCodes("<Badge><span>x</span></Badge>")).toContain("slot-constraint-violation");
    expect(gate("<Badge>plain **md**</Badge>").ok).toBe(true);
  });

  it("nested-block-primitive-forbidden fires at any depth inside a block primitive", () => {
    expect(errorCodes('<Callout><Decision title="d">x</Decision></Callout>')).toContain(
      "nested-block-primitive-forbidden",
    );
    expect(errorCodes(`<Decision title="d">x ${KPI}</Decision>`)).toContain(
      "nested-block-primitive-forbidden",
    );
  });

  it("allows inline Badge and allowlisted HTML inside block slots", () => {
    expect(
      gate(
        '<Callout>see <Badge tone="info">new</Badge> and <details><summary>s</summary>more</details></Callout>',
      ).ok,
    ).toBe(true);
  });

  it("warns non-blockingly on raw level-1 headings only", () => {
    const result = gate("# Title\n\ntext\n");
    expect(result.ok).toBe(true);
    expect(result.diagnostics.map((d) => `${d.severity}:${d.code}`)).toEqual([
      "warning:body-h1-warning",
    ]);
    expect(gate("## H2\n\ntext\n").diagnostics).toEqual([]);
  });

  it("extracts media refs from markdown images and Figure with exact positions", () => {
    const result = gate('![alt text](./a.png)\n\n<Figure src="./b.png" alt="B" />\n');
    expect(result.mediaRefs).toEqual([
      { kind: "markdown-image", src: "./a.png", alt: "alt text", line: 1, column: 1 },
      { kind: "figure", src: "./b.png", alt: "B", line: 3, column: 1 },
    ]);
  });

  it("gates pure CommonMark .md raw HTML nodes case-insensitively across single- and multi-line blocks", () => {
    const catalog = createBuiltinCatalog();
    expect(
      runGate(
        '<DETAILS open title="ok"><!-- comment --><SUMMARY>Hi</SUMMARY></DETAILS>\n',
        catalog,
        { mode: "md" },
      ).ok,
    ).toBe(true);
    expect(
      runGate("<details><script>evil()</script></details>\n", catalog, {
        mode: "md",
      }).diagnostics.map((d) => d.code),
    ).toEqual(["html-tag-forbidden"]);
    expect(
      runGate("<DIV>block</DIV>\n", catalog, { mode: "md" }).diagnostics.map((d) => d.code),
    ).toEqual(["html-tag-forbidden"]);
    expect(
      runGate("<Callout>mdx only</Callout>\n", catalog, { mode: "md" }).diagnostics.map(
        (d) => d.code,
      ),
    ).toEqual(["unknown-tag"]);
    expect(
      runGate('<details class="x" onclick="y" client:load>z</details>\n', catalog, {
        mode: "md",
      }).diagnostics.map((d) => d.code),
    ).toEqual(["html-attr-forbidden", "event-attr-forbidden", "client-directive-forbidden"]);
  });
});
