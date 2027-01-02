import { getBrowserGlobal } from "./dom-types.ts";
import type { MinimalDomElement } from "./dom-types.ts";

function activateTab(root: MinimalDomElement, targetIndex: number, focusTab: boolean): void {
  const tabs = root.querySelectorAll('[role="tab"]');
  const panels = root.querySelectorAll('[role="tabpanel"]');
  if (tabs.length === 0) return;
  const clamped = ((targetIndex % tabs.length) + tabs.length) % tabs.length;

  for (let i = 0; i < tabs.length; i += 1) {
    const tab = tabs[i];
    if (tab === undefined) continue;
    const selected = i === clamped;
    tab.setAttribute("aria-selected", selected ? "true" : "false");
    tab.tabIndex = selected ? 0 : -1;
    if (selected && focusTab) {
      tab.focus();
    }
  }

  for (let i = 0; i < panels.length; i += 1) {
    const panel = panels[i];
    if (panel === undefined) continue;
    panel.hidden = i !== clamped;
  }
}

function initTabs(): void {
  const win = getBrowserGlobal();
  const doc = win.document;
  if (doc === undefined) return;

  doc.addEventListener("click", (event) => {
    const tab = event.target?.closest('[role="tab"]') ?? null;
    if (tab === null) return;
    const group = tab.closest('[data-lr-behavior="tabs"]');
    if (group === null) return;
    const tabs = group.querySelectorAll('[role="tab"]');
    for (let i = 0; i < tabs.length; i += 1) {
      if (tabs[i] === tab) {
        activateTab(group, i, false);
        break;
      }
    }
  });

  doc.addEventListener("keydown", (event) => {
    const tab = event.target?.closest('[role="tab"]') ?? null;
    if (tab === null) return;
    const group = tab.closest('[data-lr-behavior="tabs"]');
    if (group === null) return;
    const tabs = group.querySelectorAll('[role="tab"]');
    let idx = -1;
    for (let i = 0; i < tabs.length; i += 1) {
      if (tabs[i] === tab) {
        idx = i;
        break;
      }
    }
    if (idx < 0) return;

    if (event.key === "ArrowRight") {
      event.preventDefault();
      activateTab(group, idx + 1, true);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      activateTab(group, idx - 1, true);
    } else if (event.key === "Home") {
      event.preventDefault();
      activateTab(group, 0, true);
    } else if (event.key === "End") {
      event.preventDefault();
      activateTab(group, tabs.length - 1, true);
    }
  });
}

initTabs();
