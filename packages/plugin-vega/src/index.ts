import type { Component, Context } from "cordis";
import { LionReportError } from "lion-report";
import type { CodeBlockRenderer, Diagnostic } from "lion-report";
import "lion-report/cordis";
import * as vega from "vega";
import { compile as compileVegaLite } from "vega-lite";
import type { TopLevelSpec } from "vega-lite";
import { parse as parseYaml } from "yaml";
import { z } from "zod";

const DEFAULT_CJK_FONT =
  '"Helvetica Neue", "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", system-ui, sans-serif';

export const VegaPluginConfigSchema = z
  .object({
    padding: z.number().int().min(0).max(200).default(18),
    fontFamily: z.string().min(1).default(DEFAULT_CJK_FONT),
    maxSpecBytes: z.number().int().min(1024).default(262_144),
  })
  .strict()
  .default({
    padding: 18,
    fontFamily: DEFAULT_CJK_FONT,
    maxSpecBytes: 262_144,
  });

export type VegaPluginConfig = z.infer<typeof VegaPluginConfigSchema>;

const VEGA_CHART_CSS = `
.lr-chart-vega {
  margin: var(--spacing-md, 16px) 0;
  padding: var(--spacing-md, 16px);
  border: 1px solid var(--color-border, #dad5c9);
  border-radius: var(--rounded-md, 8px);
  background: var(--color-card, #ffffff);
  overflow-x: auto;
}
.lr-chart-vega svg {
  display: block;
  max-width: 100%;
  height: auto;
  margin: 0 auto;
}
.lr-chart-vega svg text {
  fill: var(--color-foreground, currentColor);
}
.lr-chart-vega svg .role-axis-domain line,
.lr-chart-vega svg .role-axis-tick line {
  stroke: var(--color-border, currentColor);
}
.lr-chart-vega svg .role-axis-grid line {
  stroke: var(--color-border, currentColor);
  stroke-opacity: 0.45;
}
`;

function parseChartSpecObject(
  code: string,
  maxSpecBytes: number,
  file?: string,
  line?: number,
): Record<string, unknown> {
  if (Buffer.byteLength(code, "utf8") > maxSpecBytes) {
    throw new LionReportError({
      code: "plugin-render-failed",
      exitCode: 1,
      message: `Vega spec exceeds maxSpecBytes (${String(maxSpecBytes)} B).`,
      diagnostics: [
        {
          severity: "error",
          code: "plugin-render-failed",
          message: `Vega spec exceeds maxSpecBytes (${String(maxSpecBytes)} B).`,
          file,
          line,
        },
      ],
    });
  }

  let parsed: unknown;
  const trimmed = code.trim();
  if (trimmed.length === 0) {
    throw new LionReportError({
      code: "plugin-render-failed",
      exitCode: 1,
      message: "Empty Vega/Vega-Lite specification.",
      diagnostics: [
        {
          severity: "error",
          code: "plugin-render-failed",
          message: "Empty Vega/Vega-Lite specification.",
          file,
          line,
        },
      ],
    });
  }

  try {
    parsed = trimmed.startsWith("{") ? JSON.parse(trimmed) : parseYaml(trimmed);
  } catch (err) {
    const msg = `Invalid Vega/Vega-Lite spec syntax: ${err instanceof Error ? err.message : String(err)}`;
    throw new LionReportError({
      code: "plugin-render-failed",
      exitCode: 1,
      message: msg,
      hint: "Provide valid JSON or YAML for `vega-lite` / `vega` code blocks.",
      diagnostics: [{ severity: "error", code: "plugin-render-failed", message: msg, file, line }],
    });
  }

  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    const msg = "Vega/Vega-Lite specification must be a JSON/YAML object.";
    throw new LionReportError({
      code: "plugin-render-failed",
      exitCode: 1,
      message: msg,
      diagnostics: [{ severity: "error", code: "plugin-render-failed", message: msg, file, line }],
    });
  }

  return parsed as Record<string, unknown>;
}

/**
 * Strips XML/DOCTYPE headers, removes any forbidden `<script>`/`<foreignObject>`/`on*` attributes,
 * and deterministically scopes all SVG `id` and `#fragment` references to prevent multi-chart
 * and `--alt` bilingual DOM collisions.
 */
export function sanitizeAndScopeVegaSvg(svg: string, prefix: string): string {
  let out = svg
    .replace(/^\s*<\?xml[\s\S]*?\?>\s*/i, "")
    .replace(/^\s*<!DOCTYPE[\s\S]*?>\s*/i, "")
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");

  const idSet = new Set<string>();
  out.replace(/\bid="([^"]+)"/g, (_match, id: string) => {
    idSet.add(id);
    return _match;
  });

  if (idSet.size > 0) {
    out = out.replace(/\bid="([^"]+)"/g, (_match, id: string) => `id="${prefix}-${id}"`);
    out = out.replace(/\burl\(#([^)]+)\)/g, (_match, id: string) =>
      idSet.has(id) ? `url(#${prefix}-${id})` : _match,
    );
    out = out.replace(/\b(xlink:href|href)="#([^"]+)"/g, (_match, attr: string, id: string) =>
      idSet.has(id) ? `${attr}="#${prefix}-${id}"` : _match,
    );
  }

  return out.trim();
}

function compileToVegaSpec(
  rawSpec: Record<string, unknown>,
  lang: string,
  config: VegaPluginConfig,
): vega.Spec {
  const isVegaLite = lang.toLowerCase() === "vega-lite" || "mark" in rawSpec || "layer" in rawSpec;
  if (!isVegaLite) {
    return {
      background: "transparent",
      padding: config.padding,
      ...rawSpec,
    } as vega.Spec;
  }

  const userConfig =
    rawSpec["config"] !== null &&
    typeof rawSpec["config"] === "object" &&
    !Array.isArray(rawSpec["config"])
      ? (rawSpec["config"] as Record<string, unknown>)
      : {};

  const enrichedSpec: Record<string, unknown> = {
    background: "transparent",
    padding: {
      left: config.padding,
      right: config.padding + 4,
      top: config.padding,
      bottom: config.padding,
    },
    ...rawSpec,
    config: {
      font: config.fontFamily,
      axis: {
        labelPadding: 6,
        titlePadding: 10,
        labelLimit: 220,
      },
      legend: {
        labelLimit: 200,
      },
      ...userConfig,
    },
  };

  return compileVegaLite(enrichedSpec as unknown as TopLevelSpec).spec;
}

export function createVegaCodeBlockRenderer(
  rawConfig?: Partial<VegaPluginConfig>,
): CodeBlockRenderer {
  const config = VegaPluginConfigSchema.parse(rawConfig ?? {});

  return {
    id: "@lion-report/plugin-vega",
    priority: 10,
    languages: ["vega-lite", "vega"],
    validate(input): readonly Diagnostic[] {
      try {
        const specObj = parseChartSpecObject(
          input.code,
          config.maxSpecBytes,
          input.file,
          input.line,
        );
        compileToVegaSpec(specObj, input.lang, config);
        return [];
      } catch (err) {
        if (err instanceof LionReportError && err.diagnostics.length > 0) {
          return err.diagnostics;
        }
        return [
          {
            severity: "error",
            code: "plugin-render-failed",
            message: `Invalid ${input.lang} spec: ${err instanceof Error ? err.message : String(err)}`,
            file: input.file,
            line: input.line,
            hint: "Fix the Vega-Lite / Vega JSON or YAML specification.",
          },
        ];
      }
    },
    async render(input) {
      const specObj = parseChartSpecObject(input.code, config.maxSpecBytes);
      let vegaSpec: vega.Spec;
      try {
        vegaSpec = compileToVegaSpec(specObj, input.lang, config);
      } catch (err) {
        throw new LionReportError({
          code: "plugin-render-failed",
          exitCode: 1,
          message: `Failed to compile ${input.lang} spec: ${err instanceof Error ? err.message : String(err)}`,
        });
      }

      const view = new vega.View(vega.parse(vegaSpec), { renderer: "none" });
      try {
        const rawSvg = await view.toSVG();
        const langSlug = input.documentLang.toLowerCase().replace(/[^a-z0-9-]/g, "-");
        const prefix = `lr-vega-${langSlug}-${String(input.blockIndex)}`;
        const safeSvg = sanitizeAndScopeVegaSvg(rawSvg, prefix);
        return {
          html: `<figure class="lr-chart lr-chart-vega">${safeSvg}</figure>`,
          css: VEGA_CHART_CSS,
        };
      } finally {
        view.finalize();
      }
    },
  };
}

export const name = "@lion-report/plugin-vega";
export const inject = ["report"] as const;
export const Config = VegaPluginConfigSchema;
export function apply(ctx: Context, config: VegaPluginConfig): void {
  ctx.report.registerCodeBlockRenderer(createVegaCodeBlockRenderer(config));
}

export const pluginVega: Component.Object<VegaPluginConfig> = {
  name,
  inject: [...inject],
  Config,
  apply,
};
