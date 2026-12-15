import { getBrowserGlobal } from "../behaviors/dom-types.ts";
import type { MinimalShadowRoot } from "../behaviors/dom-types.ts";

interface ClientSnapshot {
  readonly mode: "product" | "guide";
  readonly hasProductEntry: boolean;
  readonly activeTheme: string;
  readonly activeTemplate: string;
  readonly activeLang: string;
  readonly uiLang: string;
  readonly availableThemes: readonly string[];
  readonly availableTemplates: readonly string[];
  readonly availableLangs: readonly string[];
  readonly catalogPrompt: string;
  readonly diagnostics: ReadonlyArray<{
    readonly severity: "error" | "warning";
    readonly code: string;
    readonly message: string;
  }>;
  readonly labels?: Readonly<Record<string, string>> | undefined;
}

function escapeClientHtml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function labelOf(snap: ClientSnapshot, key: string, fallback: string): string {
  return snap.labels?.[key] ?? fallback;
}

function renderWorkbenchShadowHtml(snap: ClientSnapshot, open: boolean): string {
  const errCount = snap.diagnostics.filter((d) => d.severity === "error").length;
  const warnCount = snap.diagnostics.length - errCount;
  const badgeText =
    errCount > 0 ? `${String(errCount)} err` : warnCount > 0 ? `${String(warnCount)} warn` : "OK";
  const badgeTone = errCount > 0 ? "#b42318" : warnCount > 0 ? "#9a5510" : "#1d6f42";

  const themeOpts = snap.availableThemes
    .map(
      (t) =>
        `<option value="${escapeClientHtml(t)}"${t === snap.activeTheme ? " selected" : ""}>${escapeClientHtml(t)}</option>`,
    )
    .join("");
  const tplOpts = snap.availableTemplates
    .map(
      (t) =>
        `<option value="${escapeClientHtml(t)}"${t === snap.activeTemplate ? " selected" : ""}>${escapeClientHtml(t)}</option>`,
    )
    .join("");
  const langRow =
    snap.availableLangs.length >= 2
      ? `<div class="row"><label>${escapeClientHtml(labelOf(snap, "workbench.lang", "Language"))}</label><select data-act="lang">${snap.availableLangs
          .map(
            (l) =>
              `<option value="${escapeClientHtml(l)}"${l === snap.activeLang ? " selected" : ""}>${escapeClientHtml(l)}</option>`,
          )
          .join("")}</select></div>`
      : "";

  const healthyText = escapeClientHtml(
    labelOf(snap, "workbench.healthy", "0 errors · Single-File Guard clean"),
  );
  const diagList =
    snap.diagnostics.length === 0
      ? `<div class="ok">${healthyText}</div>`
      : snap.diagnostics
          .map(
            (d) =>
              `<div class="diag ${d.severity}"><strong>[${escapeClientHtml(d.code)}]</strong> ${escapeClientHtml(d.message)}</div>`,
          )
          .join("");

  return `<style>
:host{position:fixed;right:16px;bottom:16px;z-index:2147483640;font:12px/1.45 ui-sans-serif,system-ui,sans-serif;color:#161b22}
.pill{display:inline-flex;align-items:center;gap:8px;padding:7px 12px;border-radius:999px;border:1px solid rgba(0,0,0,.16);background:#ffffff;box-shadow:0 6px 20px rgba(0,0,0,.14);cursor:pointer;font:inherit;font-weight:600}
.dot{display:inline-block;padding:1px 6px;border-radius:999px;color:#fff;font-size:11px;background:${badgeTone}}
.panel{display:${open ? "block" : "none"};width:340px;max-height:72vh;overflow:auto;margin-bottom:8px;padding:12px;border-radius:12px;border:1px solid rgba(0,0,0,.16);background:#ffffff;box-shadow:0 12px 32px rgba(0,0,0,.18)}
.row{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}
select,button.seg{font:inherit;padding:4px 8px;border-radius:6px;border:1px solid #d0d7de;background:#f6f8fa;cursor:pointer}
button.seg[data-active="true"]{background:#1d4058;color:#fff;border-color:#1d4058}
.ok{padding:6px 8px;border-radius:6px;background:#eef8f2;color:#1d6f42}
.diag{padding:6px 8px;border-radius:6px;margin-top:4px;background:#fff5f5;color:#b42318}
.diag.warning{background:#fff9eb;color:#9a5510}
details{margin-top:8px}
pre{max-height:150px;overflow:auto;padding:8px;border-radius:6px;background:#f6f8fa;font-size:11px;white-space:pre-wrap}
</style>
<div class="panel">
  <div class="row">
    <strong>${escapeClientHtml(labelOf(snap, "workbench.title", "lion-report Workbench"))}</strong>
    <div>
      ${snap.hasProductEntry ? `<button type="button" class="seg" data-act="mode" data-val="product" data-active="${String(snap.mode === "product")}">${escapeClientHtml(labelOf(snap, "workbench.modeProduct", "Report"))}</button>` : ""}
      <button type="button" class="seg" data-act="mode" data-val="guide" data-active="${String(snap.mode === "guide")}">${escapeClientHtml(labelOf(snap, "workbench.modeGuide", "Master Guide"))}</button>
    </div>
  </div>
  <div class="row"><label>${escapeClientHtml(labelOf(snap, "workbench.theme", "Theme"))}</label><select data-act="theme">${themeOpts}</select></div>
  <div class="row"><label>${escapeClientHtml(labelOf(snap, "workbench.template", "Template"))}</label><select data-act="template">${tplOpts}</select></div>
  ${langRow}
  <div class="row">
    <label>${escapeClientHtml(labelOf(snap, "workbench.appearance", "Appearance"))}</label>
    <div>
      <button type="button" class="seg" data-act="scheme" data-val="auto">${escapeClientHtml(labelOf(snap, "theme.auto", "Auto"))}</button>
      <button type="button" class="seg" data-act="scheme" data-val="light">${escapeClientHtml(labelOf(snap, "theme.light", "Light"))}</button>
      <button type="button" class="seg" data-act="scheme" data-val="dark">${escapeClientHtml(labelOf(snap, "theme.dark", "Dark"))}</button>
    </div>
  </div>
  <div>${diagList}</div>
  <details><summary>${escapeClientHtml(labelOf(snap, "workbench.catalog", "Catalog"))}</summary><pre>${escapeClientHtml(snap.catalogPrompt)}</pre></details>
</div>
<button type="button" class="pill" data-act="toggle"><span>lion-report</span><span class="dot">${escapeClientHtml(badgeText)}</span></button>`;
}

function initDevWorkbenchClient(): void {
  const win = getBrowserGlobal();
  const doc = win.document;
  if (doc === undefined) return;

  const host = doc.querySelector("lr-dev-workbench");
  if (host === null || host.attachShadow === undefined) return;

  const rawInitial = host.getAttribute("data-lr-snapshot");
  if (rawInitial === null) return;

  let snapshot = JSON.parse(rawInitial) as ClientSnapshot;
  let isOpen = false;
  const shadow: MinimalShadowRoot = host.attachShadow({ mode: "open" });

  const postPatch = (patch: Record<string, string>): void => {
    if (win.fetch === undefined) return;
    void win
      .fetch("/__lr_state", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patch),
      })
      .then(() => {
        win.location?.reload();
      });
  };

  const render = (): void => {
    shadow.innerHTML = renderWorkbenchShadowHtml(snapshot, isOpen);

    const toggleBtn = shadow.querySelector('[data-act="toggle"]');
    toggleBtn?.addEventListener("click", () => {
      isOpen = !isOpen;
      render();
    });

    const modeBtns = shadow.querySelectorAll('[data-act="mode"]');
    for (let i = 0; i < modeBtns.length; i += 1) {
      const btn = modeBtns[i];
      btn?.addEventListener("click", () => {
        const val = btn.getAttribute("data-val");
        if (val !== null) postPatch({ mode: val });
      });
    }

    const schemeBtns = shadow.querySelectorAll('[data-act="scheme"]');
    for (let i = 0; i < schemeBtns.length; i += 1) {
      const btn = schemeBtns[i];
      btn?.addEventListener("click", () => {
        const val = btn.getAttribute("data-val");
        if (val === "auto") {
          doc.documentElement.removeAttribute("data-theme");
        } else if (val !== null) {
          doc.documentElement.setAttribute("data-theme", val);
        }
      });
    }

    const themeSel = shadow.querySelector('select[data-act="theme"]');
    themeSel?.addEventListener("change", () => {
      if (themeSel.value !== undefined) postPatch({ theme: themeSel.value });
    });

    const tplSel = shadow.querySelector('select[data-act="template"]');
    tplSel?.addEventListener("change", () => {
      if (tplSel.value !== undefined) postPatch({ template: tplSel.value });
    });

    const langSel = shadow.querySelector('select[data-act="lang"]');
    langSel?.addEventListener("change", () => {
      if (langSel.value !== undefined) postPatch({ lang: langSel.value });
    });
  };

  render();

  if (win.EventSource !== undefined) {
    const es = new win.EventSource("/__lr_events");
    es.addEventListener("snapshot", (ev) => {
      try {
        snapshot = JSON.parse(ev.data) as ClientSnapshot;
        render();
      } catch {
        // Ignore malformed snapshot frame.
      }
    });
    es.addEventListener("reload", () => {
      es.close();
      win.location?.reload();
    });
  }
}

initDevWorkbenchClient();
