import type { MdNode } from "../gate/index.ts";
import type { ReportLang } from "../types.ts";

export interface SlugOptions {
  readonly langPrefix?: ReportLang | undefined;
  readonly seen?: Map<string, number> | undefined;
}

export interface TocEntry {
  readonly id: string;
  readonly text: string;
  readonly depth: 2 | 3;
  readonly children: TocEntry[];
}

export interface TocOptions {
  readonly langPrefix?: ReportLang | undefined;
}

export function extractPlainText(node: MdNode): string {
  if (typeof node.value === "string") {
    return node.value;
  }
  if (!Array.isArray(node.children)) {
    return "";
  }
  return node.children.map(extractPlainText).join("");
}

export function slugifyHeading(text: string, options?: SlugOptions): string {
  const base = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s-]/gu, "")
    .trim()
    .replace(/\s+/g, "-");
  const slug = options?.langPrefix === undefined ? base : `${options.langPrefix}-${base}`;
  const seen = options?.seen;
  if (seen === undefined) return slug;
  const count = seen.get(slug) ?? 0;
  seen.set(slug, count + 1);
  return count === 0 ? slug : `${slug}-${count}`;
}

export function extractTocEntries(root: MdNode | undefined, options?: TocOptions): TocEntry[] {
  if (root === undefined) return [];
  const seen = new Map<string, number>();
  const roots: TocEntry[] = [];
  let currentH2: TocEntry | undefined;

  function visit(node: MdNode): void {
    if (node.type === "heading") {
      if (node.depth === 2 || node.depth === 3) {
        const text = extractPlainText(node).trim();
        const entry: TocEntry = {
          id: slugifyHeading(text, { langPrefix: options?.langPrefix, seen }),
          text,
          depth: node.depth,
          children: [],
        };
        if (node.depth === 2) {
          roots.push(entry);
          currentH2 = entry;
        } else if (currentH2 !== undefined) {
          currentH2.children.push(entry);
        } else {
          roots.push(entry);
        }
      }
      return;
    }
    for (const child of node.children ?? []) {
      visit(child);
    }
  }

  visit(root);
  return roots;
}
