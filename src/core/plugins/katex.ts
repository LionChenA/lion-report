import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type katex from "katex";
import remarkMath from "remark-math";
import type { MathRenderInput, MathRenderOutput, MathRenderer, SyntaxExtension } from "./types.ts";

type KatexModule = { readonly default: typeof katex };

export type KatexOutputMode = "htmlAndMathml" | "mathml";

const requireFromHere = createRequire(import.meta.url);

let cachedInlinedKatexCss: string | undefined;

/**
 * Reads `katex/dist/katex.min.css`, rewrites all 20 `.woff2` `url(fonts/KaTeX_*.woff2)` entries
 * to `url("data:font/woff2;base64,...") format("woff2")`, and strips trailing `.woff` / `.ttf`
 * fallback declarations so zero relative font URLs reach Single-File Guard.
 */
export function loadInlinedKatexStylesheet(): string {
  if (cachedInlinedKatexCss !== undefined) {
    return cachedInlinedKatexCss;
  }

  const cssPath = requireFromHere.resolve("katex/dist/katex.min.css");
  const distDir = dirname(cssPath);
  const rawCss = readFileSync(cssPath, "utf8");

  const fontFaceSrcRe =
    /url\((['"]?)fonts\/(KaTeX_[A-Za-z0-9_-]+\.woff2)\1\)\s*format\((['"])woff2\3\)(?:\s*,\s*url\((['"]?)fonts\/KaTeX_[A-Za-z0-9_-]+\.(?:woff|ttf)\4\)\s*format\((['"])(?:woff|truetype)\5\))*/g;

  let inlinedCount = 0;
  const rewritten = rawCss.replace(fontFaceSrcRe, (_full, _q1, woff2Filename: string) => {
    const fontBytes = readFileSync(join(distDir, "fonts", woff2Filename));
    const b64 = fontBytes.toString("base64");
    inlinedCount += 1;
    return `url("data:font/woff2;base64,${b64}") format("woff2")`;
  });

  if (inlinedCount !== 20) {
    throw new Error(
      `Expected to inline 20 KaTeX .woff2 fonts from ${cssPath}, but matched ${String(inlinedCount)}.`,
    );
  }

  cachedInlinedKatexCss = rewritten;
  return rewritten;
}

/**
 * Registers `remark-math` (`singleDollarTextMath: true`) before `remark-mdx` and instructs
 * `.md` bare-brace escaping to preserve `$...$` and `$$...$$` spans.
 */
export function createKatexSyntaxExtension(): SyntaxExtension {
  return {
    id: "lion-report:builtin-katex-syntax",
    protectMathBracesInMd: true,
    applyParser(processor): void {
      processor.use(remarkMath, { singleDollarTextMath: true });
    },
  };
}

export interface CreateKatexRendererOptions {
  readonly output?: KatexOutputMode | undefined;
}

/**
 * Creates the built-in lazy KaTeX `MathRenderer`.
 * - Zero `katex` modules or fonts are loaded when a document contains no math nodes.
 * - `"htmlAndMathml"` (default) emits accessible MathML + visual HTML backed by 20 inlined `.woff2` fonts.
 * - `"mathml"` emits native MathML with zero font CSS bytes.
 */
export function createKatexMathRenderer(options: CreateKatexRendererOptions = {}): MathRenderer {
  const outputMode: KatexOutputMode = options.output ?? "htmlAndMathml";
  let katexModulePromise: Promise<KatexModule> | undefined;

  async function getKatex(): Promise<KatexModule> {
    if (katexModulePromise === undefined) {
      katexModulePromise = import("katex") as Promise<KatexModule>;
    }
    return katexModulePromise;
  }

  return {
    id: "lion-report:builtin-katex",
    priority: 0,
    async render(input: MathRenderInput): Promise<MathRenderOutput> {
      const katexMod = await getKatex();
      const katexApi = katexMod.default;
      const html = katexApi.renderToString(input.tex, {
        displayMode: input.displayMode,
        output: outputMode,
        throwOnError: false,
        strict: false,
        trust: false,
      });
      return { html };
    },
    collectDocumentCss(): string {
      if (outputMode === "mathml") {
        return ".lr-math-display { display: block; margin: 1em 0; overflow-x: auto; text-align: center; }";
      }
      return loadInlinedKatexStylesheet();
    },
  };
}
