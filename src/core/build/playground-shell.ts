import type { Diagnostic } from "../types.ts";

export interface DevSessionState {
  theme?: string | undefined;
  template?: string | undefined;
  lang: "zh" | "en";
  mode: "auto" | "light" | "dark";
  viewport: 390 | 768 | 1280;
}

export interface PlaygroundSnapshot {
  readonly state: DevSessionState;
  themes: string[];
  templates: string[];
  catalogNames: string[];
  diagnostics: Diagnostic[];
}

function esc(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function optionsList(names: readonly string[], selected: string | undefined): string {
  const items = names.length > 0 ? names : ["(default)"];
  return items
    .map((name) => {
      const active = (selected ?? "(default)") === name ? " selected" : "";
      return `<option value="${esc(name)}"${active}>${esc(name)}</option>`;
    })
    .join("");
}

function diagnosticsLine(diagnostics: readonly Diagnostic[]): string {
  const errors = diagnostics.filter((d) => d.severity === "error");
  const warnings = diagnostics.filter((d) => d.severity === "warning");
  if (errors.length === 0 && warnings.length === 0) return "gate: clean";
  const first = errors[0] ?? warnings[0];
  const label = errors.length > 0 ? `${errors.length} error(s)` : `${warnings.length} warning(s)`;
  return `gate: ${label} — [${first?.code}] ${first?.message ?? ""}`;
}

export function playgroundHtml(snapshot: PlaygroundSnapshot): string {
  const stateJson = JSON.stringify(snapshot.state);
  return `<!DOCTYPE html>
<html lang="zh">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>lion-report playground</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; display: flex; flex-direction: column; height: 100vh; background: #101214; color: #e6e8eb; font-family: "SF Mono", Menlo, Consolas, monospace; font-size: 13px; }
  #lr-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 10px 14px; border-bottom: 1px solid #2a2f36; background: #16191d; }
  #lr-bar strong { color: #7aa2ff; }
  #lr-bar label { color: #9ba6b2; }
  #lr-bar select, #lr-bar button { font: inherit; background: #1f242b; color: #e6e8eb; border: 1px solid #2a2f36; border-radius: 4px; padding: 3px 8px; cursor: pointer; }
  #lr-bar button:hover { border-color: #7aa2ff; }
  #lr-diag { padding: 6px 14px; font-size: 12px; color: #9ba6b2; border-bottom: 1px solid #2a2f36; }
  #lr-stage { flex: 1; display: flex; justify-content: center; background: #0b0d0f; overflow: auto; padding: 12px; }
  #lr-frame { width: 100%; height: 100%; border: 1px solid #2a2f36; border-radius: 6px; background: #fff; }
  details { margin-left: auto; }
  details > ul { position: absolute; right: 14px; margin: 6px 0 0; padding: 10px 14px; list-style: none; background: #1f242b; border: 1px solid #2a2f36; border-radius: 6px; max-height: 40vh; overflow: auto; z-index: 10; }
</style>
</head>
<body>
<div id="lr-bar">
  <strong>lion-report</strong>
  <label>theme <select id="lr-theme">${optionsList(snapshot.themes, snapshot.state.theme)}</select></label>
  <label>template <select id="lr-template">${optionsList(snapshot.templates, snapshot.state.template)}</select></label>
  <label>lang
    <select id="lr-lang">
      <option value="zh"${snapshot.state.lang === "zh" ? " selected" : ""}>zh</option>
      <option value="en"${snapshot.state.lang === "en" ? " selected" : ""}>en</option>
    </select>
  </label>
  <span>
    <button data-mode="auto">auto</button>
    <button data-mode="light">light</button>
    <button data-mode="dark">dark</button>
  </span>
  <span>
    <button data-viewport="390">390</button>
    <button data-viewport="768">768</button>
    <button data-viewport="1280">1280</button>
  </span>
  <details>
    <summary>catalog (${snapshot.catalogNames.length})</summary>
    <ul>${snapshot.catalogNames.map((name) => `<li>${esc(name)}</li>`).join("")}</ul>
  </details>
</div>
<div id="lr-diag">${esc(diagnosticsLine(snapshot.diagnostics))}</div>
<div id="lr-stage"><iframe id="lr-frame" src="/" title="report preview"></iframe></div>
<script>
(function () {
  var state = ${stateJson};
  var frame = document.getElementById("lr-frame");
  var diag = document.getElementById("lr-diag");

  function applyViewport(width) {
    frame.style.width = width === 1280 ? "100%" : width + "px";
  }
  function applyMode(mode) {
    var doc = frame.contentDocument;
    if (!doc) return;
    if (mode === "auto") delete doc.documentElement.dataset.theme;
    else doc.documentElement.dataset.theme = mode;
  }
  function refreshDiagnostics(diagnostics) {
    var errors = diagnostics.filter(function (d) { return d.severity === "error"; });
    var warnings = diagnostics.filter(function (d) { return d.severity === "warning"; });
    diag.textContent = (errors.length + warnings.length) === 0
      ? "gate: clean"
      : "gate: " + errors.length + " error(s), " + warnings.length + " warning(s)" +
        (errors[0] ? " — [" + errors[0].code + "] " + errors[0].message : "");
  }
  function postState(patch) {
    fetch("/__playground/api/state", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (!data.ok) { diag.textContent = "state error: " + (data.message || "unknown"); return; }
        state = data.state;
        refreshDiagnostics(data.diagnostics || []);
        applyViewport(state.viewport);
        frame.contentWindow.location.reload();
      })
      .catch(function (error) { diag.textContent = "state error: " + String(error); });
  }
  document.getElementById("lr-theme").addEventListener("change", function (event) {
    postState({ theme: event.target.value === "(default)" ? undefined : event.target.value });
  });
  document.getElementById("lr-template").addEventListener("change", function (event) {
    postState({ template: event.target.value === "(default)" ? undefined : event.target.value });
  });
  document.getElementById("lr-lang").addEventListener("change", function (event) {
    postState({ lang: event.target.value });
  });
  document.querySelectorAll("[data-mode]").forEach(function (button) {
    button.addEventListener("click", function () {
      state.mode = button.dataset.mode;
      applyMode(state.mode);
    });
  });
  document.querySelectorAll("[data-viewport]").forEach(function (button) {
    button.addEventListener("click", function () {
      state.viewport = Number(button.dataset.viewport);
      applyViewport(state.viewport);
    });
  });
  frame.addEventListener("load", function () { applyMode(state.mode); });
  applyViewport(state.viewport);
})();
</script>
</body>
</html>
`;
}

export function applyStatePatch(state: DevSessionState, patch: Record<string, unknown>): void {
  if (typeof patch["theme"] === "string" || patch["theme"] === null)
    state.theme = patch["theme"] ?? undefined;
  if (typeof patch["template"] === "string" || patch["template"] === null)
    state.template = patch["template"] ?? undefined;
  if (patch["lang"] === "zh" || patch["lang"] === "en") state.lang = patch["lang"];
  if (patch["mode"] === "auto" || patch["mode"] === "light" || patch["mode"] === "dark")
    state.mode = patch["mode"];
  if (patch["viewport"] === 390 || patch["viewport"] === 768 || patch["viewport"] === 1280)
    state.viewport = patch["viewport"];
}
