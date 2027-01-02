import { resolveEffectiveBuildOptions } from "../config/loader.ts";
import type { CliBuildFlags } from "../config/loader.ts";
import { LionReportError } from "../errors.ts";
import { canonicalizeBcp47 } from "../i18n/index.ts";
import type { ReportConfig, ReportFrontmatter, ReportLang } from "../types.ts";

export interface BilingualPairOptions {
  readonly cli?: CliBuildFlags | undefined;
  readonly config: ReportConfig;
  readonly templateDefaultTheme?: string | undefined;
}

export interface BilingualPairResolution {
  readonly lang: ReportLang;
  readonly altLang: ReportLang;
  readonly template: string;
  readonly theme: string;
}

export function validateBilingualPair(
  primary: ReportFrontmatter,
  alt: ReportFrontmatter,
  options: BilingualPairOptions,
): BilingualPairResolution {
  const shared = resolveEffectiveBuildOptions({
    cli: options.cli,
    frontmatter: primary,
    config: options.config,
    templateDefaultTheme: options.templateDefaultTheme,
  });
  const resolveLang = (frontmatter: ReportFrontmatter): ReportLang =>
    canonicalizeBcp47(frontmatter.lang ?? options.cli?.lang ?? options.config.defaults.lang);
  const lang = resolveLang(primary);
  const altLang = resolveLang(alt);
  if (lang === altLang) {
    const message = `Primary and --alt files must declare distinct BCP-47 lang values; both resolved to "${lang}"`;
    throw new LionReportError({
      code: "bilingual-lang-conflict",
      exitCode: 1,
      message,
      hint: "Declare distinct BCP-47 lang tags in primary and --alt frontmatter (for example lang: en and lang: zh).",
      diagnostics: [{ severity: "error", code: "bilingual-lang-conflict", message }],
    });
  }
  return { lang, altLang, template: shared.template, theme: shared.theme };
}
