import { slugifyHeading } from "../bilingual/index.ts";

export interface SourceRange {
  readonly start: number;
  readonly end: number;
}

export interface ProtectedRanges {
  readonly code: readonly SourceRange[];
  readonly jsx: readonly SourceRange[];
  readonly math: readonly SourceRange[];
}

export interface EscapeBareBracesOptions {
  readonly protectMath?: boolean | undefined;
}

const FENCE_RE = /^ {0,3}(`{3,}|~{3,})/;
const MATH_BLOCK_FENCE_RE = /^ {0,3}\$\$\s*$/;

function scanLine(
  line: string,
  base: number,
  code: SourceRange[],
  jsx: SourceRange[],
  math: SourceRange[],
  protectMath: boolean,
): number {
  let index = 0;
  while (index < line.length) {
    const char = line.charAt(index);
    if (char === "\\") {
      index += 2;
      continue;
    }
    if (char === "`") {
      let runEnd = index;
      while (line.charAt(runEnd) === "`") runEnd += 1;
      const tickCount = runEnd - index;
      let probe = runEnd;
      let closed = false;
      while (probe < line.length) {
        if (line.charAt(probe) !== "`") {
          probe += 1;
          continue;
        }
        let closeEnd = probe;
        while (line.charAt(closeEnd) === "`") closeEnd += 1;
        if (closeEnd - probe === tickCount) {
          code.push({ start: base + index, end: base + closeEnd });
          index = closeEnd;
          closed = true;
          break;
        }
        probe = closeEnd;
      }
      if (!closed) index = runEnd;
      continue;
    }
    if (protectMath && char === "$") {
      const isDouble = line.charAt(index + 1) === "$";
      const delim = isDouble ? "$$" : "$";
      const openEnd = index + delim.length;
      if (!isDouble && /\s/.test(line.charAt(openEnd) ?? "")) {
        index += 1;
        continue;
      }
      let probe = openEnd;
      let closedAt = -1;
      while (probe < line.length) {
        if (line.charAt(probe) === "\\") {
          probe += 2;
          continue;
        }
        if (line.startsWith(delim, probe)) {
          if (isDouble || !/\s/.test(line.charAt(probe - 1) ?? "")) {
            closedAt = probe + delim.length;
            break;
          }
        }
        probe += 1;
      }
      if (closedAt !== -1) {
        math.push({ start: base + index, end: base + closedAt });
        index = closedAt;
        continue;
      }
    }
    if (char === "<" && /[A-Za-z/]/.test(line.charAt(index + 1) ?? "")) {
      const close = line.indexOf(">", index);
      if (close !== -1) {
        jsx.push({ start: base + index, end: base + close + 1 });
        index = close + 1;
        continue;
      }
    }
    index += 1;
  }
  return index;
}

export function scanProtectedRanges(
  source: string,
  options?: EscapeBareBracesOptions,
): ProtectedRanges {
  const protectMath = options?.protectMath === true;
  const code: SourceRange[] = [];
  const jsx: SourceRange[] = [];
  const math: SourceRange[] = [];
  const lines = source.split("\n");
  let offset = 0;
  let fence: { readonly char: string; readonly length: number } | undefined;
  let inMathBlock = false;

  for (const line of lines) {
    const fenceMatch = FENCE_RE.exec(line);
    const marker = fenceMatch?.[1] ?? "";
    if (fence !== undefined) {
      code.push({ start: offset, end: offset + line.length + 1 });
      if (marker.charAt(0) === fence.char && marker.length >= fence.length) fence = undefined;
    } else if (fenceMatch !== null) {
      fence = { char: marker.charAt(0), length: marker.length };
      code.push({ start: offset, end: offset + line.length + 1 });
    } else if (protectMath && inMathBlock) {
      math.push({ start: offset, end: offset + line.length + 1 });
      if (MATH_BLOCK_FENCE_RE.test(line)) {
        inMathBlock = false;
      }
    } else if (protectMath && MATH_BLOCK_FENCE_RE.test(line)) {
      inMathBlock = true;
      math.push({ start: offset, end: offset + line.length + 1 });
    } else {
      scanLine(line, offset, code, jsx, math, protectMath);
    }
    offset += line.length + 1;
  }
  return { code, jsx, math };
}

function inRanges(position: number, ranges: readonly SourceRange[]): boolean {
  return ranges.some((range) => position >= range.start && position < range.end);
}

export function escapeBareBraces(source: string, options?: EscapeBareBracesOptions): string {
  const { code, jsx, math } = scanProtectedRanges(source, options);
  let result = "";
  for (let index = 0; index < source.length; index += 1) {
    const char = source.charAt(index);
    const isProtected = inRanges(index, code) || inRanges(index, jsx) || inRanges(index, math);
    result += !isProtected && (char === "{" || char === "}") ? `\\${char}` : char;
  }
  return result;
}

export interface HeadingIdOptions {
  readonly bilingual: boolean | (() => boolean);
}

interface HastHeadingNode {
  readonly tagName?: string | undefined;
}

interface HastVisitContext {
  readonly data: {
    readonly astro?: { readonly frontmatter?: Record<string, unknown> } | undefined;
  };
  textContent(node: HastHeadingNode): string;
  setProperty(node: HastHeadingNode, name: string, value: string): void;
}

export function createHeadingIdHastPlugin(options: HeadingIdOptions): () => unknown {
  const seenByRender = new WeakMap<object, Map<string, number>>();
  return () => ({
    name: "lion-report-heading-ids",
    element: {
      filter: ["h2", "h3"],
      visit(node: HastHeadingNode, ctx: HastVisitContext): void {
        const astro = ctx.data.astro;
        if (astro === undefined) return;
        const rawLang = astro.frontmatter?.["lrLang"];
        const isBilingual =
          typeof options.bilingual === "function" ? options.bilingual() : options.bilingual;
        const langPrefix = isBilingual && typeof rawLang === "string" ? rawLang : undefined;
        let seen = seenByRender.get(astro);
        if (seen === undefined) {
          seen = new Map<string, number>();
          seenByRender.set(astro, seen);
        }
        const id = slugifyHeading(ctx.textContent(node), { langPrefix, seen });
        ctx.setProperty(node, "id", id);
      },
    },
  });
}
