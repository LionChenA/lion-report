import { getBrowserGlobal } from "./dom-types.ts";
import type { MinimalDomElement } from "./dom-types.ts";

function parseComparableNumber(raw: string): number | undefined {
  const cleaned = raw.trim().replace(/[$€£¥,%+\s,]/g, "");
  if (cleaned.length === 0) return undefined;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : undefined;
}

function sortTableByColumn(tableHost: MinimalDomElement, th: MinimalDomElement): void {
  const table =
    tableHost.tagName.toLowerCase() === "table" ? tableHost : tableHost.querySelector("table");
  if (table === null) return;
  const tbody = table.querySelector("tbody");
  if (tbody === null) return;

  const headers = table.querySelectorAll("thead th");
  let colIndex = -1;
  for (let i = 0; i < headers.length; i += 1) {
    if (headers[i] === th) {
      colIndex = i;
      break;
    }
  }
  if (colIndex < 0) return;

  const nextDir = th.getAttribute("aria-sort") === "ascending" ? "descending" : "ascending";
  for (let i = 0; i < headers.length; i += 1) {
    const h = headers[i];
    if (h !== undefined) {
      h.removeAttribute("aria-sort");
    }
  }
  th.setAttribute("aria-sort", nextDir);

  const rowNodes = tbody.querySelectorAll("tr");
  const rows: MinimalDomElement[] = [];
  for (let i = 0; i < rowNodes.length; i += 1) {
    const row = rowNodes[i];
    if (row !== undefined) rows.push(row);
  }

  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  const sign = nextDir === "ascending" ? 1 : -1;

  rows.sort((rowA, rowB) => {
    const cellsA = rowA.querySelectorAll("td, th");
    const cellsB = rowB.querySelectorAll("td, th");
    const textA = cellsA[colIndex]?.textContent?.trim() ?? "";
    const textB = cellsB[colIndex]?.textContent?.trim() ?? "";
    const numA = parseComparableNumber(textA);
    const numB = parseComparableNumber(textB);
    if (numA !== undefined && numB !== undefined) {
      return (numA - numB) * sign;
    }
    return collator.compare(textA, textB) * sign;
  });

  for (const row of rows) {
    tbody.appendChild(row);
  }
}

function initSortTable(): void {
  const win = getBrowserGlobal();
  const doc = win.document;
  if (doc === undefined) return;

  const hosts = doc.querySelectorAll('[data-lr-behavior="sort-table"]');
  for (let i = 0; i < hosts.length; i += 1) {
    const host = hosts[i];
    if (host === undefined) continue;
    const headers = host.querySelectorAll("thead th");
    for (let j = 0; j < headers.length; j += 1) {
      const th = headers[j];
      if (th !== undefined && !th.hasAttribute("tabindex")) {
        th.tabIndex = 0;
      }
    }
  }

  doc.addEventListener("click", (event) => {
    const th = event.target?.closest("thead th") ?? null;
    if (th === null) return;
    const host = th.closest('[data-lr-behavior="sort-table"]');
    if (host === null) return;
    sortTableByColumn(host, th);
  });

  doc.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const th = event.target?.closest("thead th") ?? null;
    if (th === null) return;
    const host = th.closest('[data-lr-behavior="sort-table"]');
    if (host === null) return;
    event.preventDefault();
    sortTableByColumn(host, th);
  });
}

initSortTable();
