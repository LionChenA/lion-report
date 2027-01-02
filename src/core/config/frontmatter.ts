import { parse as parseYaml } from "yaml";
import { z } from "zod";
import { LionReportError } from "../errors.ts";
import type { Diagnostic, ReportFrontmatter } from "../types.ts";
import { AssetRefSchema, Bcp47LangSchema, ThemeRefSchema } from "./schema.ts";

export const ReportFrontmatterSchema = z
  .object({
    title: z.string().min(1),
    subtitle: z.string().min(1).optional(),
    lang: Bcp47LangSchema.optional(),
    template: AssetRefSchema.optional(),
    theme: ThemeRefSchema.optional(),
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    author: z.string().min(1).optional(),
    tags: z.array(z.string().min(1)).min(1).max(8).optional(),
    summary: z.string().min(1).optional(),
    toc: z.boolean().optional(),
  })
  .strict();

export interface FrontmatterSplit {
  /** Raw YAML between the fences; undefined when the source has no opening fence. */
  readonly yamlText: string | undefined;
  readonly closed: boolean;
  readonly body: string;
  /** 1-based source line of the first body line, preserved for downstream diagnostics. */
  readonly bodyStartLine: number;
}

export function splitFrontmatter(rawSource: string): FrontmatterSplit {
  const source = rawSource.replace(/\r\n?/g, "\n");
  if (!/^---(?:\n|$)/.test(source)) {
    return { yamlText: undefined, closed: false, body: source, bodyStartLine: 1 };
  }
  const lines = source.split("\n");
  for (let index = 1; index < lines.length; index += 1) {
    if (lines[index]?.trimEnd() === "---") {
      return {
        yamlText: lines.slice(1, index).join("\n"),
        closed: true,
        body: lines.slice(index + 1).join("\n"),
        bodyStartLine: index + 2,
      };
    }
  }
  return {
    yamlText: lines.slice(1).join("\n"),
    closed: false,
    body: "",
    bodyStartLine: lines.length + 1,
  };
}

export interface ParsedDocument {
  readonly frontmatter: ReportFrontmatter;
  readonly body: string;
  readonly bodyStartLine: number;
}

export function parseDocumentFrontmatter(rawSource: string, filePath?: string): ParsedDocument {
  const fail = (message: string): LionReportError => {
    const diagnostic: Diagnostic = {
      severity: "error",
      code: "frontmatter-invalid",
      message,
      file: filePath,
    };
    return new LionReportError({
      code: "frontmatter-invalid",
      exitCode: 1,
      message,
      diagnostics: [diagnostic],
      hint: "Frontmatter is a YAML mapping fenced by --- lines; only title is required.",
    });
  };
  const split = splitFrontmatter(rawSource);
  if (split.yamlText === undefined) throw fail("Missing YAML frontmatter block");
  if (!split.closed) throw fail("Unterminated YAML frontmatter block (missing closing ---)");
  let data: unknown;
  try {
    data = parseYaml(split.yamlText);
  } catch (error) {
    throw fail(
      `Malformed YAML frontmatter: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    throw fail("Frontmatter must be a YAML mapping of scalar keys");
  }
  const parsed = ReportFrontmatterSchema.safeParse(data);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.map(String).join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw fail(`Invalid frontmatter — ${detail}`);
  }
  return { frontmatter: parsed.data, body: split.body, bodyStartLine: split.bodyStartLine };
}
