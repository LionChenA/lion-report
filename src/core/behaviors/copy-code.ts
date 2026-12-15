import { getBrowserGlobal } from "./dom-types.ts";

function initCopyCode(): void {
  const win = getBrowserGlobal();
  const doc = win.document;
  if (doc === undefined) return;

  doc.addEventListener("click", (event) => {
    const btn = event.target?.closest('[data-lr-behavior="copy-code"]') ?? null;
    if (btn === null) return;
    const container = btn.closest(".lr-code-block") ?? btn.parentElement;
    const codeNode =
      container?.querySelector("pre code") ?? container?.querySelector("pre") ?? null;
    const text = codeNode?.textContent ?? "";
    const clipboard = win.navigator?.clipboard;
    if (clipboard === undefined || text.length === 0) return;

    const copyLabel = btn.getAttribute("data-lr-label-copy") ?? btn.textContent ?? "Copy";
    const copiedLabel = btn.getAttribute("data-lr-label-copied") ?? "Copied";

    void clipboard.writeText(text).then(() => {
      btn.setAttribute("data-copied", "true");
      btn.textContent = copiedLabel;
      win.setTimeout(() => {
        btn.removeAttribute("data-copied");
        btn.textContent = copyLabel;
      }, 1600);
    });
  });
}

initCopyCode();
