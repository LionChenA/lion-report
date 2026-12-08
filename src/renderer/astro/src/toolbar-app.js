import { defineToolbarApp } from "astro/toolbar";

const EVENT_REQUEST = "lr:request-snapshot";
const EVENT_SNAPSHOT = "lr:snapshot";
const EVENT_PATCH = "lr:patch-state";
const MODE_STORAGE_KEY = "lr-dev-color-mode";

function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function applyDocumentColorMode(mode) {
  if (mode === "light" || mode === "dark") {
    document.documentElement.dataset.theme = mode;
  } else {
    delete document.documentElement.dataset.theme;
  }
  try {
    sessionStorage.setItem(MODE_STORAGE_KEY, mode);
  } catch {}
}

function restorePersistedColorMode() {
  try {
    const saved = sessionStorage.getItem(MODE_STORAGE_KEY);
    if (saved === "light" || saved === "dark" || saved === "auto") {
      applyDocumentColorMode(saved);
      return saved;
    }
  } catch {}
  return null;
}

function applyDocumentLang(lang) {
  const root = document.documentElement;
  if (root.dataset.activeLang) {
    root.dataset.activeLang = lang;
    root.lang = lang;
    const nextTitle = lang === "zh" ? root.dataset.titleZh : root.dataset.titleEn;
    if (nextTitle) document.title = nextTitle;
    return true;
  }
  return false;
}

function populateToolbarSelect(selectHost, options, activeValue) {
  const selectEl = selectHost?.element;
  if (!selectEl) return;
  selectEl.innerHTML = options
    .map((item) => {
      const value = typeof item === "string" ? item : item.value;
      const label = typeof item === "string" ? item : item.label;
      const selected = value === activeValue ? " selected" : "";
      return `<option value="${esc(value)}"${selected}>${esc(label)}</option>`;
    })
    .join("");
  if (activeValue !== undefined && activeValue !== null) {
    selectEl.value = activeValue;
  }
}

export default defineToolbarApp({
  init(canvas, app, server) {
    const persistedMode = restorePersistedColorMode();
    let latestSnapshot = null;

    const win = document.createElement("astro-dev-toolbar-window");
    win.innerHTML = `
      <style>
        .lr-wb-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 14px;
        }
        .lr-wb-title {
          margin: 0;
          font-size: 18px;
          font-weight: 600;
          color: #ffffff;
        }
        .lr-wb-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px 14px;
          margin-bottom: 14px;
        }
        .lr-wb-field {
          display: flex;
          flex-direction: column;
          gap: 5px;
        }
        .lr-wb-field-wide {
          grid-column: 1 / -1;
        }
        .lr-wb-label {
          font-size: 12px;
          font-weight: 600;
          letter-spacing: 0.03em;
          text-transform: uppercase;
          color: #9ba6b2;
        }
        .lr-wb-btn-row {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }
        .lr-wb-section {
          border-top: 1px solid #2b303a;
          padding-top: 10px;
          margin-top: 10px;
        }
        .lr-wb-diag-list,
        .lr-wb-cat-list {
          display: flex;
          flex-direction: column;
          gap: 6px;
          max-height: 132px;
          overflow-y: auto;
          margin-top: 6px;
        }
        .lr-wb-diag-item {
          font-size: 12px;
          line-height: 1.45;
          padding: 6px 8px;
          border-radius: 6px;
          background: #1c2028;
          border: 1px solid #343841;
          color: #e6edf3;
        }
        .lr-wb-diag-item[data-sev="error"] {
          border-color: #b33e66;
          color: #f9c4d7;
        }
        .lr-wb-cat-item {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding: 6px 8px;
          border-radius: 6px;
          background: #1c2028;
          border: 1px solid #2b303a;
          font-size: 12px;
        }
        .lr-wb-cat-meta strong {
          color: #ffffff;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        }
        .lr-wb-cat-meta span {
          color: #9ba6b2;
          margin-left: 6px;
        }
      </style>
      <div class="lr-wb-head">
        <h2 class="lr-wb-title">Lion Report Workbench</h2>
        <astro-dev-toolbar-badge id="lr-wb-gate-badge" badge-style="green">gate: clean</astro-dev-toolbar-badge>
      </div>

      <div class="lr-wb-grid">
        <div class="lr-wb-field lr-wb-field-wide">
          <span class="lr-wb-label">View / Data Source</span>
          <div class="lr-wb-btn-row" id="lr-wb-source-row"></div>
        </div>

        <div class="lr-wb-field">
          <span class="lr-wb-label">Theme (L1 DESIGN.md)</span>
          <astro-dev-toolbar-select id="lr-wb-theme" select-style="purple"></astro-dev-toolbar-select>
        </div>

        <div class="lr-wb-field">
          <span class="lr-wb-label">Template Skeleton</span>
          <astro-dev-toolbar-select id="lr-wb-template" select-style="blue"></astro-dev-toolbar-select>
        </div>

        <div class="lr-wb-field">
          <span class="lr-wb-label">Language</span>
          <astro-dev-toolbar-select id="lr-wb-lang" select-style="gray"></astro-dev-toolbar-select>
        </div>

        <div class="lr-wb-field">
          <span class="lr-wb-label">Color Scheme</span>
          <div class="lr-wb-btn-row" id="lr-wb-mode-row"></div>
        </div>
      </div>

      <div class="lr-wb-section">
        <span class="lr-wb-label">Safe MDX Gate & Hot-Reload Diagnostics</span>
        <div class="lr-wb-diag-list" id="lr-wb-diags"></div>
      </div>

      <div class="lr-wb-section">
        <span class="lr-wb-label" id="lr-wb-cat-heading">Active L4 Catalog</span>
        <div class="lr-wb-cat-list" id="lr-wb-catalog"></div>
      </div>
    `;
    canvas.append(win);

    app.onToolbarPlacementUpdated(({ placement }) => {
      win.placement = placement;
    });

    const themeSelect = win.querySelector("#lr-wb-theme");
    const templateSelect = win.querySelector("#lr-wb-template");
    const langSelect = win.querySelector("#lr-wb-lang");
    const sourceRow = win.querySelector("#lr-wb-source-row");
    const modeRow = win.querySelector("#lr-wb-mode-row");
    const gateBadge = win.querySelector("#lr-wb-gate-badge");
    const diagsBox = win.querySelector("#lr-wb-diags");
    const catHeading = win.querySelector("#lr-wb-cat-heading");
    const catBox = win.querySelector("#lr-wb-catalog");

    themeSelect?.element?.addEventListener("change", (evt) => {
      server.send(EVENT_PATCH, { theme: evt.target.value });
    });
    templateSelect?.element?.addEventListener("change", (evt) => {
      server.send(EVENT_PATCH, { template: evt.target.value });
    });
    langSelect?.element?.addEventListener("change", (evt) => {
      const nextLang = evt.target.value;
      const switchedClientOnly = applyDocumentLang(nextLang);
      if (!switchedClientOnly) server.send(EVENT_PATCH, { lang: nextLang });
    });

    function renderModeButtons(activeMode) {
      modeRow.innerHTML = "";
      for (const mode of ["auto", "light", "dark"]) {
        const btn = document.createElement("astro-dev-toolbar-button");
        btn.size = "small";
        btn.buttonStyle = mode === activeMode ? "purple" : "outline";
        btn.textContent = mode;
        btn.addEventListener("click", () => {
          applyDocumentColorMode(mode);
          if (latestSnapshot) latestSnapshot.state.mode = mode;
          renderModeButtons(mode);
          server.send(EVENT_PATCH, { mode });
        });
        modeRow.append(btn);
      }
    }

    function renderSourceButtons(state) {
      sourceRow.innerHTML = "";
      const entries = state.hasProductEntry
        ? [
            { id: "product", label: `Product (${state.productLabel || "entry"})` },
            { id: "showcase", label: "Master Guide & Benchmark (Auto)" },
          ]
        : [{ id: "showcase", label: "Master Guide & Benchmark (Auto-Generated)" }];
      for (const item of entries) {
        const btn = document.createElement("astro-dev-toolbar-button");
        btn.size = "small";
        btn.buttonStyle = state.sourceMode === item.id ? "purple" : "outline";
        btn.textContent = item.label;
        btn.addEventListener("click", () => {
          if (state.sourceMode !== item.id) {
            server.send(EVENT_PATCH, { sourceMode: item.id });
          }
        });
        sourceRow.append(btn);
      }
    }

    function renderSnapshot(snapshot) {
      latestSnapshot = snapshot;
      const effectiveMode = persistedMode ?? snapshot.state.mode ?? "auto";
      renderSourceButtons(snapshot.state);
      populateToolbarSelect(themeSelect, snapshot.themes, snapshot.state.theme);
      populateToolbarSelect(templateSelect, snapshot.templates, snapshot.state.template);
      populateToolbarSelect(
        langSelect,
        [
          { value: "zh", label: "中文 (zh)" },
          { value: "en", label: "English (en)" },
        ],
        document.documentElement.dataset.activeLang || snapshot.state.lang,
      );
      renderModeButtons(effectiveMode);

      const diags = snapshot.diagnostics || [];
      const errors = diags.filter((d) => d.severity === "error");
      const warnings = diags.filter((d) => d.severity === "warning");
      if (errors.length > 0) {
        gateBadge.badgeStyle = "red";
        gateBadge.textContent = `gate: ${errors.length} error(s)`;
        app.toggleNotification({ state: true, level: "error" });
      } else if (warnings.length > 0) {
        gateBadge.badgeStyle = "yellow";
        gateBadge.textContent = `gate: ${warnings.length} warning(s)`;
        app.toggleNotification({ state: true, level: "warning" });
      } else {
        gateBadge.badgeStyle = "green";
        gateBadge.textContent = "gate: clean";
        app.toggleNotification({ state: false });
      }

      if (diags.length === 0) {
        diagsBox.innerHTML = `<div class="lr-wb-diag-item" data-sev="ok">✓ Frontmatter, 5-tier assets, Safe MDX AST gate &amp; media sandbox clean. Live hot-reload active.</div>`;
      } else {
        diagsBox.innerHTML = diags
          .map((d) => {
            const loc = d.line ? ` (${esc(d.file || "doc")}:${d.line})` : "";
            const hint = d.hint ? `<br />↳ ${esc(d.hint)}` : "";
            return `<div class="lr-wb-diag-item" data-sev="${esc(d.severity)}"><strong>[${esc(d.code)}]</strong>${loc}: ${esc(d.message)}${hint}</div>`;
          })
          .join("");
      }

      const entries = snapshot.catalogEntries || [];
      catHeading.textContent = `Active L4 Catalog (${entries.length} Primitives)`;
      catBox.innerHTML = "";
      for (const entry of entries) {
        const row = document.createElement("div");
        row.className = "lr-wb-cat-item";
        row.innerHTML = `<div class="lr-wb-cat-meta"><strong>&lt;${esc(entry.name)}&gt;</strong><span>${esc(entry.kind)} · slot:${esc(entry.slots)}</span></div>`;
        const copyBtn = document.createElement("astro-dev-toolbar-button");
        copyBtn.size = "small";
        copyBtn.buttonStyle = "outline";
        copyBtn.textContent = "Copy MDX";
        copyBtn.addEventListener("click", () => {
          navigator.clipboard?.writeText(entry.snippet);
          copyBtn.textContent = "Copied!";
          setTimeout(() => {
            copyBtn.textContent = "Copy MDX";
          }, 1000);
        });
        row.append(copyBtn);
        catBox.append(row);
      }
      win.dataset.lrReady = "true";
      win.dataset.lrSourceMode = snapshot.state.sourceMode;
    }

    server.on(EVENT_SNAPSHOT, renderSnapshot);
    server.send(EVENT_REQUEST, {});
  },
});
