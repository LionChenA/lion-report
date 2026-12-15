import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { LionReportError } from "../errors.ts";

/**
 * Resolves to `<repo-or-pkg-root>/locales` identically from both:
 * - `src/core/i18n/index.ts` (`../../../locales`)
 * - `dist/core/i18n/index.js` (`../../../locales`)
 */
const LOCALES_DIR = fileURLToPath(new URL("../../../locales", import.meta.url));

export const DEFAULT_REPORT_LANG = "en";
export const DEFAULT_UI_LANG = "en";

const LocaleRecordSchema = z.record(z.string().min(1), z.string());

export type LocaleDictionary = Readonly<Record<string, string>>;

const dictionaryCache = new Map<string, LocaleDictionary>();

/**
 * Validates and canonicalizes a single BCP-47 language tag via ECMA-402 `Intl.getCanonicalLocales`.
 * Throws `lang-invalid` (`exitCode: 2`) on empty, malformed, or comma/multi-tag inputs.
 */
export function canonicalizeBcp47(rawTag: string, sourceLabel = "lang"): string {
  const trimmed = rawTag.trim();
  if (trimmed.length === 0 || /[\s,]/.test(trimmed)) {
    throw new LionReportError({
      code: "lang-invalid",
      exitCode: 2,
      message: `Invalid BCP-47 language tag "${rawTag}" in ${sourceLabel}.`,
      hint: 'Pass a valid BCP-47 tag such as "en", "zh", "zh-CN", or "ja".',
    });
  }

  let canonicalList: string[];
  try {
    canonicalList = Intl.getCanonicalLocales(trimmed);
  } catch {
    throw new LionReportError({
      code: "lang-invalid",
      exitCode: 2,
      message: `Invalid BCP-47 language tag "${rawTag}" in ${sourceLabel}.`,
      hint: 'Pass a valid BCP-47 tag such as "en", "zh", "zh-CN", or "ja".',
    });
  }

  const canonical = canonicalList[0];
  if (canonical === undefined || canonicalList.length !== 1) {
    throw new LionReportError({
      code: "lang-invalid",
      exitCode: 2,
      message: `Invalid BCP-47 language tag "${rawTag}" in ${sourceLabel}.`,
      hint: 'Pass a single valid BCP-47 tag such as "en" or "zh-CN".',
    });
  }

  return canonical;
}

function readDictionaryFile(tag: string): LocaleDictionary | undefined {
  const cached = dictionaryCache.get(tag);
  if (cached !== undefined) {
    return cached;
  }

  const candidatePath = join(LOCALES_DIR, `${tag}.json`);
  if (!existsSync(candidatePath)) {
    return undefined;
  }

  const parsed = LocaleRecordSchema.parse(JSON.parse(readFileSync(candidatePath, "utf8")));
  const frozen = Object.freeze({ ...parsed });
  dictionaryCache.set(tag, frozen);
  return frozen;
}

/**
 * Loads the flat locale dictionary for `bcp47` following deterministic fallback:
 * `exact canonical tag` -> `lowercase exact` -> `primary language subtag` -> `"en"`.
 */
export function loadLocaleDictionary(bcp47: string): LocaleDictionary {
  const canonical = canonicalizeBcp47(bcp47);
  const lower = canonical.toLowerCase();
  const primary = lower.split("-")[0] ?? DEFAULT_REPORT_LANG;

  const fallbackEn = readDictionaryFile(DEFAULT_REPORT_LANG);
  if (fallbackEn === undefined) {
    throw new LionReportError({
      code: "locale-dictionary-missing",
      exitCode: 3,
      message: `Built-in fallback locale dictionary missing at ${join(LOCALES_DIR, "en.json")}.`,
    });
  }

  const selected =
    readDictionaryFile(canonical) ?? readDictionaryFile(lower) ?? readDictionaryFile(primary);

  if (selected === undefined || selected === fallbackEn) {
    return fallbackEn;
  }

  return Object.freeze({ ...fallbackEn, ...selected });
}

/** Looks up a localized message key with optional `{placeholder}` interpolation. */
export function translate(
  dictionary: LocaleDictionary,
  key: string,
  vars?: Readonly<Record<string, string>>,
): string {
  const template = dictionary[key] ?? key;
  if (vars === undefined) {
    return template;
  }
  return template.replace(/\{([A-Za-z0-9_.-]+)\}/g, (_match, token: string) => vars[token] ?? "");
}

export interface ResolveUiLangOptions {
  readonly cliUiLang?: string | undefined;
  readonly envUiLang?: string | undefined;
  readonly userPrefUiLang?: string | undefined;
}

/**
 * Resolves the terminal/Workbench UI language strictly isolated from report output `lang`:
 * `--ui-lang` > `LION_REPORT_LANG` > `~/.config/lion-report/config.json` `uiLang` > `"en"`.
 */
export function resolveUiLang(options: ResolveUiLangOptions = {}): string {
  const candidate = options.cliUiLang ?? options.envUiLang ?? options.userPrefUiLang;
  if (candidate === undefined || candidate.trim().length === 0) {
    return DEFAULT_UI_LANG;
  }
  return canonicalizeBcp47(candidate, "uiLang");
}

export function getLocalesDirectory(): string {
  return LOCALES_DIR;
}
