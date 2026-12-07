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

const HEADING_RE = /^ {0,3}(#{2,3})\s+(.+?)\s*#*\s*$/;
const FENCE_RE = /^ {0,3}(`{3,}|~{3,})/;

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

export function extractTocEntries(markdownBody: string, options?: TocOptions): TocEntry[] {
  const seen = new Map<string, number>();
  const roots: TocEntry[] = [];
  let currentH2: TocEntry | undefined;
  let fenceMarker: string | undefined;
  for (const line of markdownBody.split("\n")) {
    const fence = FENCE_RE.exec(line);
    if (fence !== null) {
      const marker = fence[1] ?? "";
      if (fenceMarker === undefined) fenceMarker = marker;
      else if (marker.charAt(0) === fenceMarker.charAt(0)) fenceMarker = undefined;
      continue;
    }
    if (fenceMarker !== undefined) continue;
    const match = HEADING_RE.exec(line);
    if (match === null) continue;
    const depth = match[1]?.length === 2 ? 2 : 3;
    const text = (match[2] ?? "").trim();
    const entry: TocEntry = {
      id: slugifyHeading(text, { langPrefix: options?.langPrefix, seen }),
      text,
      depth,
      children: [],
    };
    if (depth === 2) {
      roots.push(entry);
      currentH2 = entry;
    } else if (currentH2 !== undefined) {
      currentH2.children.push(entry);
    } else {
      roots.push(entry);
    }
  }
  return roots;
}
