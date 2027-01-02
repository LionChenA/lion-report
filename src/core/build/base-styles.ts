export const BASE_STYLES = `
*, *::before, *::after { box-sizing: border-box; }

html {
  overflow-x: clip;
  background: var(--color-background);
  color: var(--color-foreground);
  font-family: var(--font-body);
  font-size: var(--text-body);
  font-weight: var(--weight-body, 400);
  line-height: var(--leading-body);
}

body {
  margin: 0;
  background: var(--color-background);
  color: var(--color-foreground);
}

img, svg, video { max-width: 100%; height: auto; }

a { color: var(--color-primary); }

hr { border: 0; border-top: 1px solid var(--color-border); margin: var(--spacing-lg) 0; }

.lr-lang-pane { min-width: 0; }

.lr-prose { min-width: 0; }

.lr-prose h2 {
  margin: var(--spacing-xl) 0 var(--spacing-sm);
  font-family: var(--font-heading);
  font-size: var(--text-heading);
  font-weight: var(--weight-heading, 600);
  line-height: var(--leading-heading);
  letter-spacing: var(--tracking-heading, normal);
  color: var(--color-foreground);
  text-wrap: balance;
}

.lr-prose h3 {
  margin: var(--spacing-lg) 0 var(--spacing-xs);
  font-family: var(--font-heading);
  font-size: calc(var(--text-heading) * 0.82);
  font-weight: var(--weight-heading, 600);
  line-height: var(--leading-heading);
  letter-spacing: var(--tracking-heading, normal);
  color: var(--color-foreground);
}

.lr-prose p { margin: var(--spacing-sm) 0; }

.lr-prose ul, .lr-prose ol { margin: var(--spacing-sm) 0; padding-left: var(--spacing-lg); }

.lr-prose li { margin: var(--spacing-xs) 0; }

.lr-prose blockquote {
  margin: var(--spacing-md) 0;
  padding: var(--spacing-sm) var(--spacing-md);
  border-left: 3px solid var(--color-border);
  background: var(--color-muted);
  border-radius: 0 var(--rounded-md) var(--rounded-md) 0;
  color: var(--color-muted-foreground);
}

.lr-prose code {
  font-family: var(--font-mono);
  font-size: var(--text-mono);
  font-weight: var(--weight-mono, 400);
  line-height: var(--leading-mono);
  background: var(--color-muted);
  border-radius: var(--rounded-sm);
  padding: 0.1em 0.35em;
}

.lr-prose pre {
  margin: var(--spacing-md) 0;
  padding: var(--spacing-md);
  background: var(--color-muted);
  border: 1px solid var(--color-border);
  border-radius: var(--rounded-md);
  overflow-x: auto;
}

.lr-prose pre code { background: none; padding: 0; font-size: var(--text-mono); }

.lr-prose table {
  border-collapse: collapse;
  width: 100%;
  margin: var(--spacing-md) 0;
  background: var(--color-card);
  border: 1px solid var(--color-border);
  border-radius: var(--rounded-md);
  font-size: var(--text-mono);
  line-height: var(--leading-mono);
}

.lr-prose th, .lr-prose td {
  border: 1px solid var(--color-border);
  padding: var(--spacing-sm);
  text-align: left;
  vertical-align: top;
}

.lr-prose thead th {
  background: var(--color-muted);
  font-family: var(--font-heading);
  color: var(--color-foreground);
}

.lr-prose tbody tr:nth-child(even) { background: color-mix(in oklab, var(--color-muted) 45%, transparent); }

.lr-prose details {
  margin: var(--spacing-md) 0;
  padding: var(--spacing-sm) var(--spacing-md);
  border: 1px solid var(--color-border);
  border-radius: var(--rounded-md);
  background: var(--color-card);
}

.lr-prose summary { cursor: pointer; font-family: var(--font-heading); color: var(--color-foreground); }

.lr-prose mark { background: color-mix(in oklab, var(--color-accent) 24%, transparent); }

.lr-math-display {
  margin: var(--spacing-md) 0;
  overflow-x: auto;
  text-align: center;
}

@media print {
  html[data-print-force-light="true"] { color-scheme: light !important; }

  .lr-btn-toggle, .lr-toc-sidebar { display: none !important; }

  html[data-print-bilingual="both"] .lr-lang-pane { display: block !important; }

  html[data-print-expand-details="true"] details > *:not(summary) { display: block !important; }
  html[data-print-expand-details="true"] details::details-content {
    content-visibility: visible;
    display: block;
  }
}
`.trimStart();

/** Generates dynamic BCP-47 pane visibility selectors for any active language pair. */
export function buildBilingualPaneCss(langs: readonly [string, string]): string {
  const esc = (tag: string): string => tag.replaceAll('"', '\\"');
  const [a, b] = langs;
  return [
    `html[data-active-lang="${esc(a)}"] .lr-lang-pane:not([data-lang-pane="${esc(a)}"]) { display: none; }`,
    `html[data-active-lang="${esc(b)}"] .lr-lang-pane:not([data-lang-pane="${esc(b)}"]) { display: none; }`,
  ].join("\n");
}
