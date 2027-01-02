import { getBrowserGlobal } from "./dom-types.ts";

const STORAGE_KEY = "lion-report:theme";
const MODES = ["auto", "light", "dark"] as const;
type ThemeMode = (typeof MODES)[number];

function isThemeMode(val: string | null): val is ThemeMode {
  return val === "auto" || val === "light" || val === "dark";
}

function initThemeToggle(): void {
  const win = getBrowserGlobal();
  const doc = win.document;
  if (doc === undefined) return;

  const root = doc.documentElement;
  let current: ThemeMode = "auto";

  try {
    const saved = win.localStorage?.getItem(STORAGE_KEY) ?? null;
    if (isThemeMode(saved)) {
      current = saved;
    }
  } catch {
    // `file://` origins may forbid storage access; degrade gracefully to session state.
  }

  const syncUi = (mode: ThemeMode): void => {
    if (mode === "auto") {
      root.removeAttribute("data-theme");
    } else {
      root.setAttribute("data-theme", mode);
    }

    const buttons = doc.querySelectorAll('[data-lr-behavior="theme-toggle"]');
    for (let i = 0; i < buttons.length; i += 1) {
      const btn = buttons[i];
      if (btn === undefined) continue;
      btn.setAttribute("data-theme-state", mode);
      const label = btn.getAttribute(`data-lr-label-${mode}`);
      if (label !== null && label.length > 0) {
        btn.textContent = label;
      }
    }
  };

  syncUi(current);

  doc.addEventListener("click", (event) => {
    const btn = event.target?.closest('[data-lr-behavior="theme-toggle"]') ?? null;
    if (btn === null) return;
    const idx = MODES.indexOf(current);
    current = MODES[(idx + 1) % MODES.length] ?? "auto";
    try {
      if (current === "auto") {
        win.localStorage?.removeItem(STORAGE_KEY);
      } else {
        win.localStorage?.setItem(STORAGE_KEY, current);
      }
    } catch {
      // Ignore `file://` storage restrictions.
    }
    syncUi(current);
  });
}

initThemeToggle();
