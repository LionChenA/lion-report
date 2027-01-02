import { CURRENT_LION_REPORT_VERSION } from "../assets/semver.ts";

export interface BuildCspDirectiveOptions {
  readonly scriptHashes: readonly string[];
  /** Dev-mode only override (`'self' ws: wss:`); production `buildReport()` always keeps `'none'`. */
  readonly connectSrc?: string | undefined;
  /** Dev-mode only override (`'self' 'unsafe-inline'`); production `buildReport()` always uses SHA-256 hashes or `'none'`. */
  readonly scriptSrcOverride?: string | undefined;
}

/**
 * Formats the mandatory `<meta http-equiv="Content-Security-Policy">` policy (`D-05` Verdict 2):
 * `default-src 'none'; connect-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; script-src <'none' | 'sha256-...'>; base-uri 'none'; form-action 'none'; object-src 'none';`
 */
export function buildMandatoryCspPolicy(options: BuildCspDirectiveOptions): string {
  const connectSrc = options.connectSrc ?? "'none'";
  const scriptSrc =
    options.scriptSrcOverride ??
    (options.scriptHashes.length === 0 ? "'none'" : options.scriptHashes.join(" "));

  return (
    [
      "default-src 'none'",
      `connect-src ${connectSrc}`,
      "img-src data:",
      "font-src data:",
      "style-src 'unsafe-inline'",
      `script-src ${scriptSrc}`,
      "base-uri 'none'",
      "form-action 'none'",
      "object-src 'none'",
    ].join("; ") + ";"
  );
}

function escapeHtmlAttr(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function escapeHtmlText(raw: string): string {
  return raw.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export interface AssembleSingleFileHtmlOptions {
  readonly lang: string;
  readonly activeLang?: string | undefined;
  readonly bilingualLangPair?: readonly [string, string] | undefined;
  readonly htmlDataAttrs?: Readonly<Record<string, string>> | undefined;
  readonly title: string;
  readonly assetsProvenance: string;
  readonly mergedCss: string;
  readonly bodyInnerHtml: string;
  readonly behaviorScriptsHtml: string;
  readonly cspScriptHashes: readonly string[];
  readonly generatorVersion?: string | undefined;
}

/**
 * Assembles the final deterministic single-file HTML5 document with mandatory `<meta>` CSP at the
 * top of `<head>`, provenance metadata, merged inline `<style data-lr-styles>`, body markup, and L1 scripts.
 */
export function assembleSingleFileHtml(options: AssembleSingleFileHtmlOptions): string {
  const csp = buildMandatoryCspPolicy({ scriptHashes: options.cspScriptHashes });
  const generator = `lion-report/${options.generatorVersion ?? CURRENT_LION_REPORT_VERSION}`;

  const htmlAttrs: string[] = [`lang="${escapeHtmlAttr(options.lang)}"`];
  if (options.activeLang !== undefined) {
    htmlAttrs.push(`data-active-lang="${escapeHtmlAttr(options.activeLang)}"`);
  }
  if (options.bilingualLangPair !== undefined) {
    htmlAttrs.push(
      `data-lr-langs="${escapeHtmlAttr(`${options.bilingualLangPair[0]},${options.bilingualLangPair[1]}`)}"`,
    );
  }
  if (options.htmlDataAttrs !== undefined) {
    for (const [attrName, attrVal] of Object.entries(options.htmlDataAttrs)) {
      htmlAttrs.push(`${attrName}="${escapeHtmlAttr(attrVal)}"`);
    }
  }

  const scriptSection =
    options.behaviorScriptsHtml.length > 0 ? `\n${options.behaviorScriptsHtml}` : "";

  return [
    "<!DOCTYPE html>",
    `<html ${htmlAttrs.join(" ")}>`,
    "<head>",
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${escapeHtmlAttr(csp)}">`,
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<meta name="generator" content="${escapeHtmlAttr(generator)}">`,
    `<meta name="lion-report-assets" content="${escapeHtmlAttr(options.assetsProvenance)}">`,
    `<title>${escapeHtmlText(options.title)}</title>`,
    `<style data-lr-styles>${options.mergedCss}</style>`,
    "</head>",
    `<body>${options.bodyInnerHtml}${scriptSection}</body>`,
    "</html>",
    "",
  ].join("\n");
}
