import { readFile } from "node:fs/promises";
import type { MediaBudgetTracker } from "../media/index.ts";
import { inlineMediaFile } from "../media/index.ts";
import { splitFrontmatter } from "../config/index.ts";
import type { ReportRenderContext } from "./context.ts";
import { escapeBareBraces, scanProtectedRanges } from "./mdx-preprocess.ts";
import type { SourceRange } from "./mdx-preprocess.ts";

export const CONTEXT_MODULE_ID = "\0virtual:report-context";
export const COMPONENTS_MODULE_ID = "\0virtual:report-components";
const CONTEXT_SPECIFIER = "virtual:report-context";
const COMPONENTS_SPECIFIER = "virtual:report-components";
const PRIMARY_SPECIFIER = "virtual:external-doc/primary.mdx";
const ALT_SPECIFIER = "virtual:external-doc/alt.mdx";
const ASSET_SPECIFIER_PREFIX = "lr-asset:";
const ALT_PLACEHOLDER_BODY = "Alternative-language document placeholder.\n";

export interface VirtualDocState {
  readonly primaryAbs: string;
  readonly altAbs: string;
  readonly primarySourcePath: string;
  readonly altSourcePath?: string | undefined;
  readonly primaryBaseDir: string;
  readonly altBaseDir?: string | undefined;
  readonly primaryExt: string;
  readonly altExt?: string | undefined;
  readonly primaryPrefix?: "zh" | "en" | undefined;
  readonly altPrefix?: "zh" | "en" | undefined;
  readonly tracker: MediaBudgetTracker;
  readonly context: ReportRenderContext;
  readonly templatePath: string;
  readonly componentPaths: Readonly<Record<string, string>>;
}

export interface VirtualReportPlugin {
  readonly name: string;
  readonly enforce: "pre";
  resolveId(source: string): string | null;
  load(id: string): Promise<string | null>;
}

function withoutQuery(id: string): string {
  const query = id.indexOf("?");
  return query === -1 ? id : id.slice(0, query);
}

function inCode(position: number, ranges: readonly SourceRange[]): boolean {
  return ranges.some((range) => position >= range.start && position < range.end);
}

function spliceSpans(
  source: string,
  spans: readonly { start: number; end: number; text: string }[],
): string {
  let result = source;
  for (const span of [...spans].sort((a, b) => b.start - a.start)) {
    result = result.slice(0, span.start) + span.text + result.slice(span.end);
  }
  return result;
}

function escapeHtmlAttr(value: string): string {
  return value.replaceAll('"', "&quot;").replaceAll("<", "&lt;");
}

const MD_IMAGE_RE = /!\[([^\]]*)\]\(([^()\s]+)(?:\s+"[^"]*")?\s*\)/g;
const FIGURE_TAG_RE = /<Figure\b[^>]*>/g;
const FIGURE_SRC_RE = /\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)')/;
const FIGURE_SRC_SPAN_RE = /\ssrc\s*=\s*(?:"[^"]*"|'[^']*')/;

async function rewriteMarkdownImages(
  body: string,
  baseDir: string,
  tracker: MediaBudgetTracker,
): Promise<string> {
  const { code } = scanProtectedRanges(body);
  const spans: { start: number; end: number; text: string }[] = [];
  for (const match of body.matchAll(MD_IMAGE_RE)) {
    const start = match.index ?? 0;
    if (inCode(start, code)) continue;
    const src = match[2] ?? "";
    if (src === "") continue;
    const inlined = await inlineMediaFile(src, baseDir, tracker);
    const alt = escapeHtmlAttr(match[1] ?? "");
    spans.push({
      start,
      end: start + match[0].length,
      text: `<img src="${inlined.dataUri}" alt="${alt}" />`,
    });
  }
  return spliceSpans(body, spans);
}

async function rewriteFigureTags(
  body: string,
  baseDir: string,
  tracker: MediaBudgetTracker,
): Promise<string> {
  const { code } = scanProtectedRanges(body);
  const spans: { start: number; end: number; text: string }[] = [];
  for (const match of body.matchAll(FIGURE_TAG_RE)) {
    const start = match.index ?? 0;
    const tagText = match[0];
    if (inCode(start, code)) continue;
    const srcMatch = FIGURE_SRC_RE.exec(tagText);
    const src = srcMatch?.[1] ?? srcMatch?.[2];
    if (src === undefined || src === "") continue;
    const inlined = await inlineMediaFile(src, baseDir, tracker);
    spans.push({
      start,
      end: start + tagText.length,
      text: tagText.replace(FIGURE_SRC_SPAN_RE, ` src="${inlined.dataUri}"`),
    });
  }
  return spliceSpans(body, spans);
}

async function loadMdxBody(state: VirtualDocState, which: "primary" | "alt"): Promise<string> {
  const sourcePath = which === "primary" ? state.primarySourcePath : state.altSourcePath;
  if (sourcePath === undefined) return ALT_PLACEHOLDER_BODY;
  const stagedPath = which === "primary" ? state.primaryAbs : state.altAbs;
  const raw = await readFile(stagedPath, "utf8");
  const body = splitFrontmatter(raw).body;
  const ext = which === "primary" ? state.primaryExt : state.altExt;
  const escaped = ext === ".md" ? escapeBareBraces(body) : body;
  const baseDir =
    which === "primary" ? state.primaryBaseDir : (state.altBaseDir ?? state.primaryBaseDir);
  const withImages = await rewriteMarkdownImages(escaped, baseDir, state.tracker);
  const processed = await rewriteFigureTags(withImages, baseDir, state.tracker);
  const lang = (which === "primary" ? state.primaryPrefix : state.altPrefix) ?? "zh";
  return `---\nlrLang: ${lang}\n---\n\n${processed}`;
}

function contextModule(state: VirtualDocState): string {
  return `export default ${JSON.stringify(state.context)};\n`;
}

function componentsModule(state: VirtualDocState): string {
  const names = Object.keys(state.componentPaths);
  const imports = ['import __lr_template from "lr-asset:template";'];
  for (const name of names) imports.push(`import ${name} from "lr-asset:component/${name}";`);
  const entries = names.map((name) => `  ${JSON.stringify(name)}: ${name},`);
  return [
    ...imports,
    "export const ActiveTemplate = __lr_template;",
    "export const catalogComponents = {",
    ...entries,
    "};",
    "",
  ].join("\n");
}

export function createVirtualReportPlugin(getState: () => VirtualDocState): VirtualReportPlugin {
  return {
    name: "lion-report-virtual-doc",
    enforce: "pre",
    resolveId(source: string): string | null {
      const state = getState();
      switch (source) {
        case CONTEXT_SPECIFIER:
          return CONTEXT_MODULE_ID;
        case COMPONENTS_SPECIFIER:
          return COMPONENTS_MODULE_ID;
        case PRIMARY_SPECIFIER:
          return state.primaryAbs;
        case ALT_SPECIFIER:
          return state.altAbs;
        default:
          break;
      }
      if (!source.startsWith(ASSET_SPECIFIER_PREFIX)) return null;
      const target = source.slice(ASSET_SPECIFIER_PREFIX.length);
      if (target === "template") return state.templatePath;
      if (target.startsWith("component/")) {
        const name = target.slice("component/".length);
        return state.componentPaths[name] ?? null;
      }
      return null;
    },
    async load(id: string): Promise<string | null> {
      const state = getState();
      const base = withoutQuery(id);
      if (base === CONTEXT_MODULE_ID) return contextModule(state);
      if (base === COMPONENTS_MODULE_ID) return componentsModule(state);
      if (base === state.primaryAbs) return loadMdxBody(state, "primary");
      if (base === state.altAbs) return loadMdxBody(state, "alt");
      return null;
    },
  };
}
