import { formatAssetsProvenanceMeta } from "../assets/lock-state.ts";
import type { ProvenanceAssetRecord } from "../assets/lock-state.ts";
import { slugifyHeading } from "../bilingual/toc.ts";
import { buildBilingualPaneCss } from "../build/base-styles.ts";
import type { RenderDoc, RenderTocEntry } from "../build/context.ts";
import type { CheckReportResult } from "../build/preflight.ts";
import { resolvePrimitiveJsonSchema, validatePrimitiveProps } from "../catalog/validator.ts";
import { LionReportError } from "../errors.ts";
import { scanPrimitiveAttrs } from "../gate/attrs.ts";
import { L3_TAGS, parseBody } from "../gate/index.ts";
import type { MdNode } from "../gate/index.ts";
import { loadLocaleDictionary, translate } from "../i18n/index.ts";
import type { LocaleDictionary } from "../i18n/index.ts";
import type {
  CodeBlockRenderer,
  MathRenderer,
  PipelineHooks,
  StaticComponentDescriptor,
} from "../plugins/types.ts";
import type { Diagnostic, PrimitiveDefinition } from "../types.ts";
import { resolveAndBundleActiveBehaviors } from "./behaviors.ts";
import {
  deriveComponentHostTag,
  mergeAndOptimizeStylesheets,
  scopeComponentStylesheet,
  verifyStylesheetSecurity,
} from "./css-scope.ts";
import { assembleSingleFileHtml } from "./html-document.ts";
import {
  createLockedLiquidEngine,
  normalizePropsForLiquid,
  renderComponentLiquidSync,
  renderTemplateLayoutLiquidSync,
} from "./liquid.ts";

const VOID_L3_TAGS: ReadonlySet<string> = new Set(["br", "wbr", "hr"]);

function escapeHtmlText(raw: string): string {
  return raw.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function escapeHtmlAttr(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function extractPlainText(node: MdNode): string {
  if (typeof node.value === "string") {
    return node.value;
  }
  if (!Array.isArray(node.children)) {
    return "";
  }
  return node.children.map(extractPlainText).join("");
}

function formatLangBadge(bcp47: string): string {
  const lower = bcp47.toLowerCase();
  if (lower === "zh" || lower.startsWith("zh-")) {
    return "中";
  }
  return bcp47.toUpperCase();
}

function renderTocHtml(entries: readonly RenderTocEntry[]): string {
  if (entries.length === 0) return "";
  const items = entries.map((entry) => {
    const link = `<a href="#${escapeHtmlAttr(entry.slug)}">${escapeHtmlText(entry.text)}</a>`;
    if (entry.children.length === 0) {
      return `<li>${link}</li>`;
    }
    const subItems = entry.children
      .map(
        (child) =>
          `<li><a href="#${escapeHtmlAttr(child.slug)}">${escapeHtmlText(child.text)}</a></li>`,
      )
      .join("");
    return `<li>${link}<ol class="lr-toc-sublist">${subItems}</ol></li>`;
  });
  return `<ol class="lr-toc-list">${items.join("")}</ol>`;
}

interface PaneRenderState {
  readonly documentLang: string;
  readonly langPrefix?: string | undefined;
  readonly i18n: LocaleDictionary;
  readonly headingSeen: Map<string, number>;
  readonly mediaMap: ReadonlyMap<string, string>;
  readonly codeBlockRenderers: readonly CodeBlockRenderer[];
  readonly mathRenderers: readonly MathRenderer[];
  readonly staticComponentsByTag: ReadonlyMap<string, StaticComponentDescriptor>;
  readonly usedPrimitives: Map<string, PrimitiveDefinition>;
  readonly extraCssChunks: Set<string>;
  readonly usedMathRenderers: Set<MathRenderer>;
  readonly declaredBehaviors: Set<string>;
  readonly warnings: Diagnostic[];
  codeBlockIndex: number;
  mathNodeIndex: number;
}

export interface CompiledReportOutput {
  readonly html: string;
  readonly diagnostics: readonly Diagnostic[];
}

export async function compileCheckedReportToHtml(
  checked: CheckReportResult,
  hooks: PipelineHooks,
): Promise<CompiledReportOutput> {
  const liquidEngine = createLockedLiquidEngine();
  const codeBlockRenderers = [...(hooks.codeBlockRenderers ?? [])].sort(
    (a, b) => b.priority - a.priority,
  );
  const mathRenderers = [...(hooks.mathRenderers ?? [])].sort((a, b) => b.priority - a.priority);
  const staticComponentsByTag = new Map<string, StaticComponentDescriptor>(
    (hooks.staticComponents ?? []).map((item) => [item.tagName, item]),
  );

  const usedPrimitives = new Map<string, PrimitiveDefinition>();
  const extraCssChunks = new Set<string>();
  const usedMathRenderers = new Set<MathRenderer>();
  const declaredBehaviors = new Set<string>(checked.templateAsset.manifest.behaviors ?? []);
  const runtimeWarnings: Diagnostic[] = [];

  for (const def of checked.catalog.list()) {
    for (const beh of def.behaviors ?? []) {
      declaredBehaviors.add(beh);
    }
  }
  for (const sc of hooks.staticComponents ?? []) {
    for (const beh of sc.behaviors ?? []) {
      declaredBehaviors.add(beh);
    }
  }

  async function renderNodes(
    nodes: readonly MdNode[] | undefined,
    state: PaneRenderState,
  ): Promise<string> {
    if (nodes === undefined || nodes.length === 0) return "";
    const parts: string[] = [];
    for (const node of nodes) {
      parts.push(await renderNode(node, state));
    }
    return parts.join("");
  }

  async function renderFlowNodes(
    nodes: readonly MdNode[] | undefined,
    state: PaneRenderState,
  ): Promise<string> {
    if (nodes === undefined || nodes.length === 0) return "";
    const parts: string[] = [];
    for (const node of nodes) {
      parts.push(await renderNode(node, state));
    }
    return parts.filter((chunk) => chunk.length > 0).join("\n");
  }

  async function renderCodeBlock(node: MdNode, state: PaneRenderState): Promise<string> {
    const code = node.value ?? "";
    const lang = (node.lang ?? "").trim();
    const meta = node.meta ?? undefined;
    const blockIndex = state.codeBlockIndex;
    state.codeBlockIndex += 1;

    const copyLabel = translate(state.i18n, "code.copy");
    const copiedLabel = translate(state.i18n, "code.copied");

    for (const renderer of state.codeBlockRenderers) {
      const langMatches =
        renderer.languages === "*" ||
        renderer.languages.some((item) => item.toLowerCase() === lang.toLowerCase());
      if (!langMatches) continue;

      const out = await renderer.render({
        code,
        lang,
        meta,
        documentLang: state.documentLang,
        copyLabel,
        copiedLabel,
        blockIndex,
      });
      if (out === undefined) continue;

      if (out.css !== undefined && out.css.trim().length > 0) {
        verifyStylesheetSecurity(out.css, renderer.id);
        state.extraCssChunks.add(out.css);
      }
      for (const beh of out.behaviors ?? []) {
        state.declaredBehaviors.add(beh);
      }
      for (const d of out.diagnostics ?? []) {
        state.warnings.push(d);
      }
      return out.html;
    }

    const classAttr =
      lang.length > 0 ? ` class="language-${escapeHtmlAttr(lang.toLowerCase())}"` : "";
    return `<pre><code${classAttr}>${escapeHtmlText(code)}</code></pre>`;
  }

  async function renderMathNode(
    node: MdNode,
    displayMode: boolean,
    state: PaneRenderState,
  ): Promise<string> {
    const tex = node.value ?? "";
    const nodeIndex = state.mathNodeIndex;
    state.mathNodeIndex += 1;

    const renderer = state.mathRenderers[0];
    if (renderer === undefined) {
      const escaped = escapeHtmlText(tex);
      return displayMode
        ? `<div class="lr-math-display"><code>${escaped}</code></div>`
        : `<code class="lr-math-inline">${escaped}</code>`;
    }

    const out = await renderer.render({ tex, displayMode, nodeIndex });
    state.usedMathRenderers.add(renderer);
    for (const d of out.diagnostics ?? []) {
      state.warnings.push(d);
    }
    return displayMode
      ? `<div class="lr-math-display">${out.html}</div>`
      : `<span class="lr-math-inline">${out.html}</span>`;
  }

  async function renderJsxElement(node: MdNode, state: PaneRenderState): Promise<string> {
    const name = node.name;
    if (typeof name !== "string" || name.length === 0) {
      return renderNodes(node.children, state);
    }

    if (L3_TAGS.has(name)) {
      const attrs: string[] = [];
      for (const attr of node.attributes ?? []) {
        if (attr.type !== "mdxJsxAttribute" || typeof attr.name !== "string") continue;
        if (attr.value === null || attr.value === undefined) {
          attrs.push(attr.name);
        } else if (typeof attr.value === "string") {
          attrs.push(`${attr.name}="${escapeHtmlAttr(attr.value)}"`);
        }
      }
      const attrSuffix = attrs.length > 0 ? ` ${attrs.join(" ")}` : "";
      if (VOID_L3_TAGS.has(name)) {
        return `<${name}${attrSuffix}>`;
      }
      const inner =
        node.type === "mdxJsxFlowElement"
          ? await renderFlowNodes(node.children, state)
          : await renderNodes(node.children, state);
      return `<${name}${attrSuffix}>${inner}</${name}>`;
    }

    const definition = checked.catalog.get(name);
    if (definition === undefined) {
      throw new LionReportError({
        code: "unknown-tag",
        exitCode: 1,
        message: `Unregistered primitive <${name}> reached renderer.`,
      });
    }

    state.usedPrimitives.set(definition.name, definition);

    const scan = scanPrimitiveAttrs(node);
    const validated = validatePrimitiveProps(definition, Object.fromEntries(scan.extracted));
    if (!validated.ok) {
      throw new LionReportError({
        code: "schema-violation",
        exitCode: 1,
        message: `<${definition.name}> failed prop validation during render: ${validated.issues.map((i) => i.message).join("; ")}`,
      });
    }

    const props: Record<string, unknown> = { ...validated.data };
    if (definition.name === "Figure" && typeof props["src"] === "string") {
      props["src"] = state.mediaMap.get(props["src"]) ?? props["src"];
    }

    const slotHtml =
      definition.slots === "none"
        ? ""
        : definition.slots === "inline-text"
          ? await renderNodes(node.children, state)
          : await renderFlowNodes(node.children, state);

    const hostTag =
      definition.hostTag ??
      (definition.id !== undefined
        ? deriveComponentHostTag(definition.id)
        : `lr-${definition.name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase()}`);

    const staticComp = state.staticComponentsByTag.get(name);
    if (staticComp !== undefined) {
      const innerHtml = await staticComp.render(props, slotHtml);
      return `<${hostTag}>${innerHtml}</${hostTag}>`;
    }

    if (definition.templateLiquid === undefined) {
      throw new LionReportError({
        code: "asset-manifest-invalid",
        exitCode: 1,
        message: `Component <${definition.name}> has neither template.liquid nor a StaticComponentDescriptor render() hook.`,
      });
    }

    const normalizedProps = normalizePropsForLiquid(props, resolvePrimitiveJsonSchema(definition));
    const innerHtml = renderComponentLiquidSync({
      engine: liquidEngine,
      templateSource: definition.templateLiquid,
      filepath: definition.id ?? definition.name,
      normalizedProps,
      trustedSlotHtml: slotHtml,
      i18n: state.i18n,
    });
    return `<${hostTag}>${innerHtml}</${hostTag}>`;
  }

  async function renderTable(node: MdNode, state: PaneRenderState): Promise<string> {
    const rows = node.children ?? [];
    if (rows.length === 0) return "<table></table>";
    const aligns = node.align ?? [];
    const headRow = rows[0];
    const bodyRows = rows.slice(1);

    const renderRowCells = async (
      row: MdNode | undefined,
      cellTag: "th" | "td",
    ): Promise<string> => {
      if (row === undefined) return "";
      const cells = row.children ?? [];
      const renderedCells: string[] = [];
      for (let i = 0; i < cells.length; i += 1) {
        const cell = cells[i];
        if (cell === undefined) continue;
        const align = aligns[i];
        const alignAttr =
          align === "left" || align === "center" || align === "right"
            ? ` style="text-align: ${align}"`
            : "";
        renderedCells.push(
          `<${cellTag}${alignAttr}>${await renderNodes(cell.children, state)}</${cellTag}>`,
        );
      }
      return `<tr>${renderedCells.join("")}</tr>`;
    };

    const theadHtml = `<thead>${await renderRowCells(headRow, "th")}</thead>`;
    if (bodyRows.length === 0) {
      return `<table>${theadHtml}</table>`;
    }
    const trList: string[] = [];
    for (const r of bodyRows) {
      trList.push(await renderRowCells(r, "td"));
    }
    return `<table>${theadHtml}<tbody>${trList.join("")}</tbody></table>`;
  }

  async function renderNode(node: MdNode, state: PaneRenderState): Promise<string> {
    switch (node.type) {
      case "root":
        return renderFlowNodes(node.children, state);
      case "paragraph":
        return `<p>${await renderNodes(node.children, state)}</p>`;
      case "heading": {
        const depth = Math.min(6, Math.max(1, node.depth ?? 2));
        const inner = await renderNodes(node.children, state);
        if (depth === 2 || depth === 3) {
          const id = slugifyHeading(extractPlainText(node), {
            langPrefix: state.langPrefix,
            seen: state.headingSeen,
          });
          return `<h${String(depth)} id="${escapeHtmlAttr(id)}">${inner}</h${String(depth)}>`;
        }
        return `<h${String(depth)}>${inner}</h${String(depth)}>`;
      }
      case "text":
        return escapeHtmlText(node.value ?? "");
      case "inlineCode":
        return `<code>${escapeHtmlText(node.value ?? "")}</code>`;
      case "emphasis":
        return `<em>${await renderNodes(node.children, state)}</em>`;
      case "strong":
        return `<strong>${await renderNodes(node.children, state)}</strong>`;
      case "delete":
        return `<del>${await renderNodes(node.children, state)}</del>`;
      case "break":
        return "<br>";
      case "thematicBreak":
        return "<hr>";
      case "blockquote":
        return `<blockquote>${await renderFlowNodes(node.children, state)}</blockquote>`;
      case "list": {
        const isOrdered = node.ordered === true;
        const tag = isOrdered ? "ol" : "ul";
        const startAttr =
          isOrdered && typeof node.start === "number" && node.start !== 1
            ? ` start="${String(node.start)}"`
            : "";
        const items: string[] = [];
        for (const item of node.children ?? []) {
          items.push(await renderNode(item, state));
        }
        return `<${tag}${startAttr}>${items.join("")}</${tag}>`;
      }
      case "listItem": {
        const checkbox =
          typeof node.checked === "boolean"
            ? `<input type="checkbox" disabled${node.checked ? " checked" : ""}> `
            : "";
        const children = node.children ?? [];
        if (children.length === 1 && children[0]?.type === "paragraph") {
          return `<li>${checkbox}${await renderNodes(children[0].children, state)}</li>`;
        }
        return `<li>${checkbox}${await renderFlowNodes(children, state)}</li>`;
      }
      case "link": {
        const href = escapeHtmlAttr(node.url ?? "");
        const titleAttr =
          typeof node.title === "string" && node.title.length > 0
            ? ` title="${escapeHtmlAttr(node.title)}"`
            : "";
        return `<a href="${href}"${titleAttr}>${await renderNodes(node.children, state)}</a>`;
      }
      case "image": {
        const rawUrl = node.url ?? "";
        const src = escapeHtmlAttr(state.mediaMap.get(rawUrl) ?? rawUrl);
        const alt = escapeHtmlAttr(node.alt ?? "");
        const titleAttr =
          typeof node.title === "string" && node.title.length > 0
            ? ` title="${escapeHtmlAttr(node.title)}"`
            : "";
        return `<img src="${src}" alt="${alt}"${titleAttr}>`;
      }
      case "table":
        return renderTable(node, state);
      case "code":
        return renderCodeBlock(node, state);
      case "math":
        return renderMathNode(node, true, state);
      case "inlineMath":
        return renderMathNode(node, false, state);
      case "html":
        return node.value ?? "";
      case "mdxJsxFlowElement":
      case "mdxJsxTextElement":
        return renderJsxElement(node, state);
      default:
        return renderNodes(node.children, state);
    }
  }

  async function renderDocumentPane(options: {
    readonly renderDoc: RenderDoc;
    readonly ast: MdNode;
    readonly mediaMap: ReadonlyMap<string, string>;
    readonly langPrefix?: string | undefined;
    readonly otherLang?: string | undefined;
  }): Promise<string> {
    const i18n = loadLocaleDictionary(options.renderDoc.lang);
    const paneState: PaneRenderState = {
      documentLang: options.renderDoc.lang,
      langPrefix: options.langPrefix,
      i18n,
      headingSeen: new Map<string, number>(),
      mediaMap: options.mediaMap,
      codeBlockRenderers,
      mathRenderers,
      staticComponentsByTag,
      usedPrimitives,
      extraCssChunks,
      usedMathRenderers,
      declaredBehaviors,
      warnings: runtimeWarnings,
      codeBlockIndex: 0,
      mathNodeIndex: 0,
    };

    const contentHtml = await renderNode(options.ast, paneState);
    const hasRequiredTocHeadings =
      checked.templateAsset.shortName === "research"
        ? options.renderDoc.tocEntries.some((entry) => entry.depth === 2)
        : options.renderDoc.tocEntries.length > 0;
    const showToc = options.renderDoc.toc && hasRequiredTocHeadings;
    const tocHtml = showToc ? renderTocHtml(options.renderDoc.tocEntries) : "";

    const fm = options.renderDoc.frontmatter;
    const tags = fm.tags ?? [];
    const hasTags = tags.length > 0;
    const hasMeta = Boolean(fm.author || fm.date || hasTags);
    const footerMetaParts = [fm.author, fm.date].filter(
      (part): part is string => typeof part === "string" && part.length > 0,
    );
    const langToggleLabel =
      checked.context.bilingual && checked.altLang !== undefined
        ? `${formatLangBadge(checked.lang)} / ${formatLangBadge(checked.altLang)}`
        : formatLangBadge(options.renderDoc.lang);

    const layoutHtml = renderTemplateLayoutLiquidSync({
      engine: liquidEngine,
      layoutSource: checked.templateLayoutLiquid,
      filepath: checked.templateAsset.id,
      contextVars: {
        title: fm.title,
        subtitle: fm.subtitle ?? null,
        author: fm.author ?? null,
        date: fm.date ?? null,
        tags: [...tags],
        hasTags,
        hasMeta,
        summary: fm.summary ?? null,
        showToc,
        bilingual: checked.context.bilingual,
        themeToggle: checked.config.themeToggle,
        langToggleLabel,
        footerMeta: footerMetaParts.length > 0 ? footerMetaParts.join(" · ") : null,
        lang: options.renderDoc.lang,
        altLang: options.otherLang ?? null,
      },
      trustedRegions: {
        header: "",
        toc: tocHtml,
        content: contentHtml,
        footer: "",
      },
      i18n,
    });

    if (!checked.context.bilingual) {
      return layoutHtml;
    }

    return `<div class="lr-lang-pane" data-lang-pane="${escapeHtmlAttr(options.renderDoc.lang)}" data-lr-title="${escapeHtmlAttr(fm.title)}">${layoutHtml}</div>`;
  }

  const primaryAst =
    checked.primary.ast ??
    parseBody(checked.primary.gateBody, { syntaxExtensions: hooks.syntaxExtensions });
  const primaryPaneHtml = await renderDocumentPane({
    renderDoc: checked.context.primary,
    ast: primaryAst,
    mediaMap: checked.primaryMediaBySrc,
    langPrefix: checked.context.bilingual ? checked.lang : undefined,
    otherLang: checked.altLang,
  });

  let bodyInnerHtml = primaryPaneHtml;
  if (
    checked.context.bilingual &&
    checked.alt !== undefined &&
    checked.context.alt !== undefined &&
    checked.altLang !== undefined
  ) {
    const altAst =
      checked.alt.ast ??
      parseBody(checked.alt.gateBody, { syntaxExtensions: hooks.syntaxExtensions });
    const altPaneHtml = await renderDocumentPane({
      renderDoc: checked.context.alt,
      ast: altAst,
      mediaMap: checked.altMediaBySrc,
      langPrefix: checked.altLang,
      otherLang: checked.lang,
    });
    bodyInnerHtml = `${primaryPaneHtml}\n${altPaneHtml}`;
  }

  // Collect on-demand math stylesheets ONLY when >= 1 math node was actually rendered.
  for (const mathRenderer of usedMathRenderers) {
    if (mathRenderer.collectDocumentCss !== undefined) {
      const mathCss = await mathRenderer.collectDocumentCss();
      if (mathCss.trim().length > 0) {
        verifyStylesheetSecurity(mathCss, mathRenderer.id);
        extraCssChunks.add(mathCss);
      }
    }
  }

  // Scope component CSS ONLY for components actually used in the document (sorted deterministically by id/name).
  const scopedComponentCssLayers = [...usedPrimitives.values()]
    .sort((a, b) => (a.id ?? a.name).localeCompare(b.id ?? b.name))
    .map((def) => {
      const hostTag =
        def.hostTag ??
        (def.id !== undefined
          ? deriveComponentHostTag(def.id)
          : `lr-${def.name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase()}`);
      return scopeComponentStylesheet({
        css: def.styleCss ?? "",
        hostTag,
        componentKind: def.kind,
        file: def.id ?? def.name,
      });
    });

  const bilingualCss =
    checked.context.bilingual && checked.altLang !== undefined
      ? buildBilingualPaneCss([checked.lang, checked.altLang])
      : "";

  const mergedCss = await mergeAndOptimizeStylesheets(
    [
      checked.context.inlineCss,
      bilingualCss,
      checked.templateStyleCss,
      checked.templatePrintCss,
      ...scopedComponentCssLayers,
      ...extraCssChunks,
    ],
    hooks.styleOptimizers,
  );

  const behaviors = resolveAndBundleActiveBehaviors({
    bodyHtml: bodyInnerHtml,
    declaredBehaviors,
  });

  // Provenance `<meta name="lion-report-assets">`
  const provenanceRecords: ProvenanceAssetRecord[] = [
    {
      kind: "template",
      id: checked.templateAsset.id,
      version: checked.templateAsset.manifest.version,
      state: checked.templateAsset.ownershipState,
    },
  ];
  if (checked.themeAsset !== undefined) {
    provenanceRecords.push({
      kind: "theme",
      id: checked.themeAsset.id,
      version: checked.themeAsset.manifest.version,
      state: checked.themeAsset.ownershipState,
    });
  }
  for (const def of usedPrimitives.values()) {
    const compAsset = checked.assetCatalog.components.get(def.name);
    if (compAsset !== undefined) {
      provenanceRecords.push({
        kind: "component",
        id: compAsset.id,
        version: compAsset.manifest.version,
        state: compAsset.ownershipState,
      });
    } else if (def.id !== undefined) {
      provenanceRecords.push({
        kind: "component",
        id: def.id,
        version: "0.1.0",
        state: "local",
      });
    }
  }

  const htmlDataAttrs: Record<string, string> = {
    "data-print-bilingual": checked.config.print.bilingualMode,
    "data-print-expand-details": String(checked.config.print.expandDetails),
    "data-print-force-light": String(checked.config.print.forceLight),
  };

  const html = assembleSingleFileHtml({
    lang: checked.lang,
    activeLang: checked.context.bilingual ? checked.lang : undefined,
    bilingualLangPair:
      checked.context.bilingual && checked.altLang !== undefined
        ? [checked.lang, checked.altLang]
        : undefined,
    htmlDataAttrs,
    title: checked.primary.frontmatter.title,
    assetsProvenance: formatAssetsProvenanceMeta(provenanceRecords),
    mergedCss,
    bodyInnerHtml,
    behaviorScriptsHtml: behaviors.scriptTagsHtml,
    cspScriptHashes: behaviors.cspScriptHashes,
  });

  // Deduplicate any warning emitted by both synchronous `supportsLanguage()` preflight and `render()`
  const existingKeys = new Set(checked.diagnostics.map((d) => `${d.code}:${d.message}`));
  const combinedWarnings = [
    ...checked.diagnostics,
    ...runtimeWarnings.filter((d) => !existingKeys.has(`${d.code}:${d.message}`)),
  ];

  return {
    html,
    diagnostics: combinedWarnings,
  };
}
