import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  createBuiltinCatalog,
  createReportCatalog,
  defineReportPrimitive,
  exportCatalogJsonSchema,
  formatCatalogPrompt,
  validatePrimitiveProps,
} from "../../src/core/catalog/index.ts";
import { LionReportError } from "../../src/core/errors.ts";
import type { PrimitiveDefinition } from "../../src/core/types.ts";

const catalog = createBuiltinCatalog();

function def(name: string): PrimitiveDefinition {
  const found = catalog.get(name);
  if (found === undefined) throw new Error(`missing primitive ${name}`);
  return found;
}

function makeDef(name: string, tokens: readonly string[] = []): PrimitiveDefinition {
  return {
    name,
    kind: "block",
    description: "test def",
    propsSchema: z.strictObject({}),
    slots: "none",
    tokens,
  };
}

function thrownBy(run: () => unknown): LionReportError {
  try {
    run();
  } catch (error) {
    if (error instanceof LionReportError) return error;
    throw error;
  }
  throw new Error("expected LionReportError");
}

describe("defineReportPrimitive", () => {
  it("freezes the definition, populates Draft 2020-12 jsonSchema, and supports pure JSON Schema definitions", () => {
    const frozen = defineReportPrimitive(makeDef("Probe", ["colors.card"]));
    expect(Object.isFrozen(frozen)).toBe(true);
    expect(Object.isFrozen(frozen.tokens)).toBe(true);
    expect(frozen.jsonSchema).toBeDefined();

    const jsonOnly = defineReportPrimitive({
      name: "MetricBox",
      id: "@acme/metric-box",
      kind: "block",
      description: "Pure JSON Schema primitive",
      jsonSchema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        additionalProperties: false,
        required: ["label"],
        properties: {
          label: { type: "string", minLength: 1 },
          tone: { type: "string", enum: ["neutral", "info"], default: "neutral" },
        },
      },
      slots: "none",
      tokens: ["colors.card"],
    });
    expect(validatePrimitiveProps(jsonOnly, { label: "Latency" })).toEqual({
      ok: true,
      data: { label: "Latency", tone: "neutral" },
    });
    expect(validatePrimitiveProps(jsonOnly, { label: "" }).ok).toBe(false);
  });

  it.each(["callout", "1Bad", "Bad-Name", "Bad_Name", ""])("rejects name %s", (name) => {
    const error = thrownBy(() => defineReportPrimitive(makeDef(name)));
    expect(error.code).toBe("invalid-primitive");
    expect(error.exitCode).toBe(2);
  });

  it.each(["layout.x", "colors", "Colors.card", "spacings.md"])("rejects token %s", (token) => {
    expect(thrownBy(() => defineReportPrimitive(makeDef("Probe", [token]))).code).toBe(
      "invalid-primitive",
    );
  });

  it.each(["colors.card", "rounded.md", "spacing.md", "typography.mono"])(
    "accepts token %s",
    (token) => {
      expect(() => defineReportPrimitive(makeDef("Probe", [token]))).not.toThrow();
    },
  );
});

describe("isomorphic built-in Ajv2020 schemas", () => {
  it("loads all 7 built-in primitives from assets/components/* with hostTag, templateLiquid, and styleCss", () => {
    expect([...catalog.primitives.keys()]).toEqual([
      "Callout",
      "KpiGrid",
      "Compare",
      "Timeline",
      "Decision",
      "Figure",
      "Badge",
    ]);
    expect(def("Callout").kind).toBe("block");
    expect(def("Callout").hostTag).toBe("lr-callout");
    expect(def("KpiGrid").hostTag).toBe("lr-kpi-grid");
    expect(def("Badge").kind).toBe("inline");
    expect(def("Badge").hostTag).toBe("lr-badge");
    expect(def("Callout").slots).toBe("markdown");
    expect(def("KpiGrid").slots).toBe("none");
    expect(def("Compare").slots).toBe("gfm-table");
    expect(def("Compare").behaviors).toEqual(["sort-table"]);
    expect(def("Badge").slots).toBe("inline-text");
    for (const item of catalog.list()) {
      expect((item.templateLiquid ?? "").length).toBeGreaterThan(0);
      expect((item.styleCss ?? "").length).toBeGreaterThan(0);
    }
  });

  it.each([
    ["Callout", {}, { tone: "info" }],
    ["Compare", {}, { compact: false, sortable: false }],
    ["Decision", { title: "T" }, { title: "T", status: "approved" }],
    ["Figure", { src: "s", alt: "a" }, { src: "s", alt: "a", width: "prose" }],
    ["Badge", {}, { tone: "neutral" }],
  ])("applies documented Ajv2020 defaults for %s", (name, props, expected) => {
    const result = validatePrimitiveProps(def(name), props);
    expect(result).toEqual({ ok: true, data: expected });
  });

  it.each([
    ["Callout", { tone: "verdict", title: "T" }],
    [
      "KpiGrid",
      { columns: 3, items: [{ label: "l", value: "v", delta: "d", tone: "success", note: "n" }] },
    ],
    ["KpiGrid", { items: [{ label: "l", value: "v" }] }],
    ["Compare", { caption: "C", highlight: 2, compact: true, sortable: true }],
    ["Timeline", { items: [{ date: "2026-12-01", title: "t", status: "done", detail: "d" }] }],
    ["Decision", { title: "T", status: "rejected", date: "d", owner: "o" }],
    ["Figure", { src: "s", alt: "a", caption: "c", source: "src", width: "full" }],
    ["Badge", { tone: "danger" }],
  ])("accepts valid props for %s", (name, props) => {
    expect(validatePrimitiveProps(def(name), props).ok).toBe(true);
  });

  it.each([
    ["Callout", { tone: "urgent" }],
    ["Callout", { title: "" }],
    ["Callout", { tone: "info", rogue: 1 }],
    ["KpiGrid", {}],
    ["KpiGrid", { items: [] }],
    ["KpiGrid", { items: Array.from({ length: 9 }, () => ({ label: "l", value: "v" })) }],
    ["KpiGrid", { items: [{ label: "l", value: "v", tone: "up" }] }],
    ["KpiGrid", { items: [{ label: "l", value: "v", tone: "down" }] }],
    ["KpiGrid", { columns: 5, items: [{ label: "l", value: "v" }] }],
    ["KpiGrid", { items: [{ label: "l", value: "v", rogue: 1 }] }],
    ["Compare", { highlight: 0 }],
    ["Compare", { caption: "" }],
    ["Timeline", {}],
    ["Timeline", { items: [{ date: "d", title: "t", status: "later" }] }],
    ["Decision", {}],
    ["Decision", { title: "" }],
    ["Figure", {}],
    ["Figure", { src: "", alt: "a" }],
    ["Badge", { tone: "up" }],
  ])("rejects invalid props for %s", (name, props) => {
    expect(validatePrimitiveProps(def(name), props).ok).toBe(false);
  });
});

describe("createReportCatalog", () => {
  const first = makeDef("Alpha");
  const second = makeDef("Alpha");

  it("rejects duplicates with duplicate-primitive exitCode 1", () => {
    const error = thrownBy(() => createReportCatalog([first, second]));
    expect(error.code).toBe("duplicate-primitive");
    expect(error.exitCode).toBe(1);
  });

  it("allowOverrideNames lets a later entry replace an earlier one", () => {
    expect(
      createReportCatalog([first, second], { allowOverrideNames: new Set(["Alpha"]) }).get("Alpha"),
    ).toBe(second);
  });

  it("allowOverrideNames does not cover other names", () => {
    expect(() =>
      createReportCatalog([first, second, makeDef("Beta")], {
        allowOverrideNames: new Set(["Beta"]),
      }),
    ).toThrowError(LionReportError);
  });
});

describe("exportCatalogJsonSchema", () => {
  it("emits the Draft 2020-12 envelope with per-primitive entries", () => {
    const exported = exportCatalogJsonSchema(catalog);
    expect(exported.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
    expect(exported.catalogVersion).toBe(1);
    expect(Object.keys(exported.primitives).sort()).toEqual([
      "Badge",
      "Callout",
      "Compare",
      "Decision",
      "Figure",
      "KpiGrid",
      "Timeline",
    ]);
    const callout = exported.primitives["Callout"];
    if (callout === undefined) throw new Error("missing Callout entry");
    expect(callout.kind).toBe("block");
    expect(callout.slots).toBe("markdown");
    expect(callout.tokens).toContain("colors.card");
    expect(JSON.stringify(callout.props)).toContain('"additionalProperties":false');
    expect(JSON.stringify(callout.props.required ?? [])).not.toContain("tone");
  });

  it("filters to a single primitive and throws unknown-primitive exitCode 2 otherwise", () => {
    expect(Object.keys(exportCatalogJsonSchema(catalog, "Badge").primitives)).toEqual(["Badge"]);
    const error = thrownBy(() => exportCatalogJsonSchema(catalog, "Nope"));
    expect(error.code).toBe("unknown-primitive");
    expect(error.exitCode).toBe(2);
  });
});

describe("formatCatalogPrompt", () => {
  it("has a 3-line rule header, ordered primitive cards, and is deterministic", () => {
    const prompt = formatCatalogPrompt(catalog);
    expect(prompt).toBe(formatCatalogPrompt(catalog));
    expect(prompt.split("\n").filter((line) => /^[123]\./.test(line))).toHaveLength(3);
    for (const name of [
      "Callout",
      "KpiGrid",
      "Compare",
      "Timeline",
      "Decision",
      "Figure",
      "Badge",
    ]) {
      expect(prompt).toContain(`### ${name}`);
    }
    expect(prompt).toContain("```mdx");
    expect(prompt).toContain('tone?: "neutral"|"info"|"verdict"|"caution"|"danger" = "info"');
  });

  it("honors filterName and throws unknown-primitive otherwise", () => {
    const prompt = formatCatalogPrompt(catalog, "Badge");
    expect(prompt).toContain("### Badge");
    expect(prompt).not.toContain("KpiGrid");
    expect(thrownBy(() => formatCatalogPrompt(catalog, "Nope")).code).toBe("unknown-primitive");
  });
});
