import type { TocEntry } from "../bilingual/index.ts";
import type { ReportConfig, ReportFrontmatter, ReportLang } from "../types.ts";

export interface RenderTocChild {
  readonly depth: 2 | 3;
  readonly text: string;
  readonly slug: string;
}

export interface RenderTocEntry {
  readonly depth: 2 | 3;
  readonly text: string;
  readonly slug: string;
  readonly children: readonly RenderTocChild[];
}

export interface RenderDoc {
  readonly frontmatter: ReportFrontmatter;
  readonly lang: ReportLang;
  readonly toc: boolean;
  readonly tocEntries: readonly RenderTocEntry[];
}

export interface ReportRenderContext {
  readonly activeLang: ReportLang;
  readonly bilingual: boolean;
  readonly titles?: Readonly<Record<string, string>> | undefined;
  readonly config: ReportConfig;
  readonly primary: RenderDoc;
  readonly alt?: RenderDoc | undefined;
  readonly inlineCss: string;
}

function toRenderToc(entries: readonly TocEntry[]): RenderTocEntry[] {
  return entries.map((entry) => ({
    depth: entry.depth,
    text: entry.text,
    slug: entry.id,
    children: entry.children.map((child) => ({
      depth: child.depth,
      text: child.text,
      slug: child.id,
    })),
  }));
}

export interface AssembleContextInput {
  readonly bilingual: boolean;
  readonly primaryFrontmatter: ReportFrontmatter;
  readonly primaryLang: ReportLang;
  readonly altFrontmatter?: ReportFrontmatter | undefined;
  readonly altLang?: ReportLang | undefined;
  readonly toc: boolean;
  readonly primaryTocEntries: readonly TocEntry[];
  readonly altTocEntries?: readonly TocEntry[] | undefined;
  readonly config: ReportConfig;
  readonly inlineCss: string;
}

export function assembleRenderContext(input: AssembleContextInput): ReportRenderContext {
  const primary: RenderDoc = {
    frontmatter: input.primaryFrontmatter,
    lang: input.primaryLang,
    toc: input.toc,
    tocEntries: toRenderToc(input.primaryTocEntries),
  };
  const alt =
    input.bilingual && input.altFrontmatter !== undefined && input.altLang !== undefined
      ? {
          frontmatter: input.altFrontmatter,
          lang: input.altLang,
          toc: input.toc,
          tocEntries: toRenderToc(input.altTocEntries ?? []),
        }
      : undefined;

  const titles: Record<string, string> | undefined =
    input.bilingual && input.altFrontmatter !== undefined && input.altLang !== undefined
      ? {
          [input.primaryLang]: input.primaryFrontmatter.title,
          [input.altLang]: input.altFrontmatter.title,
        }
      : undefined;

  return {
    activeLang: input.primaryLang,
    bilingual: input.bilingual,
    titles,
    config: input.config,
    primary,
    alt,
    inlineCss: input.inlineCss,
  };
}
