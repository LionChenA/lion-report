import { instance as loadViz } from "@viz-js/viz";
import type { Viz } from "@viz-js/viz";
import type { Component, Context } from "cordis";
import { LionReportError } from "lion-report";
import type { CodeBlockRenderer, Diagnostic } from "lion-report";
import "lion-report/cordis";
import { z } from "zod";

const DEFAULT_CJK_FONT =
  "Helvetica Neue, PingFang SC, Microsoft YaHei, Noto Sans CJK SC, sans-serif";

export const GraphvizPluginConfigSchema = z
  .object({
    engine: z.enum(["dot", "neato", "fdp", "sfdp", "circo", "twopi"]).default("dot"),
    /** R-02 empirical CJK safe node margin preventing glyph clipping in headless WASM rendering. */
    nodeMargin: z.string().min(1).default("0.28,0.14"),
    fontName: z.string().min(1).default(DEFAULT_CJK_FONT),
    maxSourceBytes: z.number().int().min(1024).default(262_144),
  })
  .strict()
  .default({
    engine: "dot",
    nodeMargin: "0.28,0.14",
    fontName: DEFAULT_CJK_FONT,
    maxSourceBytes: 262_144,
  });

export type GraphvizPluginConfig = z.infer<typeof GraphvizPluginConfigSchema>;

const GRAPHVIZ_CHART_CSS = `
.lr-chart-graphviz {
  margin: var(--spacing-md, 16px) 0;
  padding: var(--spacing-md, 16px);
  border: 1px solid var(--color-border, #dad5c9);
  border-radius: var(--rounded-md, 8px);
  background: var(--color-card, #ffffff);
  overflow-x: auto;
}
.lr-chart-graphviz svg {
  display: block;
  max-width: 100%;
  height: auto;
  margin: 0 auto;
}
.lr-chart-graphviz svg text {
  fill: var(--color-foreground, currentColor);
}
.lr-chart-graphviz svg .node path,
.lr-chart-graphviz svg .node ellipse,
.lr-chart-graphviz svg .node polygon,
.lr-chart-graphviz svg .node rect {
  stroke: var(--color-primary, currentColor);
  fill: var(--color-muted, transparent);
}
.lr-chart-graphviz svg .edge path {
  stroke: var(--color-muted-foreground, currentColor);
}
.lr-chart-graphviz svg .edge polygon {
  stroke: var(--color-muted-foreground, currentColor);
  fill: var(--color-muted-foreground, currentColor);
}
`;

let vizInstancePromise: Promise<Viz> | undefined;
function getVizInstance(): Promise<Viz> {
  vizInstancePromise ??= loadViz();
  return vizInstancePromise;
}

/**
 * Strips XML/DOCTYPE prologues, removes `<script>`/`<foreignObject>`/`on*` attributes,
 * removes opaque white Graphviz canvas background polygons, and deterministically scopes
 * SVG `id` + `#fragment` refs to prevent collisions across multiple charts or `--alt` panes.
 */
export function sanitizeAndScopeGraphvizSvg(svg: string, prefix: string): string {
  let out = svg
    .replace(/^\s*<\?xml[\s\S]*?\?>\s*/i, "")
    .replace(/^\s*<!DOCTYPE[\s\S]*?>\s*/i, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/<polygon fill="white" stroke="none"[^>]*\/>/gi, "");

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

function renderDotToSvg(viz: Viz, dotSource: string, config: GraphvizPluginConfig): string {
  const trimmed = dotSource.trim();
  if (trimmed.length === 0) {
    throw new LionReportError({
      code: "plugin-render-failed",
      exitCode: 1,
      message: "Empty Graphviz DOT source.",
    });
  }

  const result = viz.render(trimmed, {
    format: "svg",
    engine: config.engine,
    graphAttributes: {
      bgcolor: "transparent",
      fontname: config.fontName,
    },
    nodeAttributes: {
      margin: config.nodeMargin,
      fontname: config.fontName,
    },
    edgeAttributes: {
      fontname: config.fontName,
    },
  });

  if (result.status !== "success") {
    const errText = result.errors.map((e) => e.message).join("; ") || "Graphviz render failed";
    throw new LionReportError({
      code: "plugin-render-failed",
      exitCode: 1,
      message: `Graphviz DOT syntax error: ${errText}`,
      hint: "Fix the Graphviz DOT syntax in the code block.",
    });
  }

  return result.output;
}

export function createGraphvizCodeBlockRenderer(
  rawConfig?: Partial<GraphvizPluginConfig>,
): CodeBlockRenderer {
  const config = GraphvizPluginConfigSchema.parse(rawConfig ?? {});

  return {
    id: "@lion-report/plugin-graphviz",
    priority: 10,
    languages: ["dot", "graphviz"],
    async validate(input): Promise<readonly Diagnostic[]> {
      if (Buffer.byteLength(input.code, "utf8") > config.maxSourceBytes) {
        return [
          {
            severity: "error",
            code: "plugin-render-failed",
            message: `Graphviz DOT source exceeds maxSourceBytes (${String(config.maxSourceBytes)} B).`,
            file: input.file,
            line: input.line,
          },
        ];
      }
      try {
        const viz = await getVizInstance();
        renderDotToSvg(viz, input.code, config);
        return [];
      } catch (err) {
        return [
          {
            severity: "error",
            code: "plugin-render-failed",
            message: err instanceof Error ? err.message : String(err),
            file: input.file,
            line: input.line,
            hint: "Fix the Graphviz DOT syntax in the code block.",
          },
        ];
      }
    },
    async render(input) {
      if (Buffer.byteLength(input.code, "utf8") > config.maxSourceBytes) {
        throw new LionReportError({
          code: "plugin-render-failed",
          exitCode: 1,
          message: `Graphviz DOT source exceeds maxSourceBytes (${String(config.maxSourceBytes)} B).`,
        });
      }
      const viz = await getVizInstance();
      const rawSvg = renderDotToSvg(viz, input.code, config);
      const langSlug = input.documentLang.toLowerCase().replace(/[^a-z0-9-]/g, "-");
      const prefix = `lr-dot-${langSlug}-${String(input.blockIndex)}`;
      const safeSvg = sanitizeAndScopeGraphvizSvg(rawSvg, prefix);
      return {
        html: `<figure class="lr-chart lr-chart-graphviz">${safeSvg}</figure>`,
        css: GRAPHVIZ_CHART_CSS,
      };
    },
  };
}

export const name = "@lion-report/plugin-graphviz";
export const inject = ["report"] as const;
export const Config = GraphvizPluginConfigSchema;
export function apply(ctx: Context, config: GraphvizPluginConfig): void {
  ctx.report.registerCodeBlockRenderer(createGraphvizCodeBlockRenderer(config));
}

export const pluginGraphviz: Component.Object<GraphvizPluginConfig> = {
  name,
  inject: [...inject],
  Config,
  apply,
};
