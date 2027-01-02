import { getBrowserGlobal } from "./dom-types.ts";

const STORAGE_KEY = "lion-report:lang";

function initLangToggle(): void {
  const win = getBrowserGlobal();
  const doc = win.document;
  if (doc === undefined) return;

  const root = doc.documentElement;
  const rawPair = root.getAttribute("data-lr-langs") ?? "";
  const langs = rawPair
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  if (langs.length < 2) return;

  let active = root.getAttribute("data-active-lang") ?? langs[0] ?? "en";

  try {
    const saved = win.localStorage?.getItem(STORAGE_KEY) ?? null;
    if (saved !== null && langs.includes(saved)) {
      active = saved;
    }
  } catch {
    // Ignore `file://` storage restrictions.
  }

  const applyLang = (nextLang: string): void => {
    active = nextLang;
    root.setAttribute("data-active-lang", nextLang);
    root.setAttribute("lang", nextLang);

    const panes = doc.querySelectorAll(".lr-lang-pane");
    for (let i = 0; i < panes.length; i += 1) {
      const pane = panes[i];
      if (pane === undefined) continue;
      if (pane.getAttribute("data-lang-pane") === nextLang) {
        const paneTitle = pane.getAttribute("data-lr-title");
        if (paneTitle !== null && paneTitle.length > 0) {
          doc.title = paneTitle;
        }
      }
    }
  };

  applyLang(active);

  doc.addEventListener("click", (event) => {
    const btn = event.target?.closest('[data-lr-behavior="lang-toggle"]') ?? null;
    if (btn === null) return;
    const explicitTarget = btn.getAttribute("data-lr-target-lang");
    const idx = langs.indexOf(active);
    const next =
      explicitTarget !== null && langs.includes(explicitTarget)
        ? explicitTarget
        : (langs[(idx + 1) % langs.length] ?? active);
    try {
      win.localStorage?.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore `file://` storage restrictions.
    }
    applyLang(next);
  });
}

initLangToggle();
