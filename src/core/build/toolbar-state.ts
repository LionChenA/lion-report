import type { Diagnostic, PrimitiveDefinition } from "../types.ts";

export const TOOLBAR_APP_ID = "lion-report";
export const TOOLBAR_EVENT_REQUEST = "lr:request-snapshot";
export const TOOLBAR_EVENT_SNAPSHOT = "lr:snapshot";
export const TOOLBAR_EVENT_PATCH = "lr:patch-state";

export type DevSourceMode = "product" | "showcase";

export interface DevSessionState {
  sourceMode: DevSourceMode;
  readonly hasProductEntry: boolean;
  readonly productLabel?: string | undefined;
  theme?: string | undefined;
  template?: string | undefined;
  lang: "zh" | "en";
  bilingual: boolean;
  mode: "auto" | "light" | "dark";
}

export interface CatalogToolbarEntry {
  readonly name: string;
  readonly kind: "block" | "inline";
  readonly slots: string;
  readonly description: string;
  readonly snippet: string;
}

export interface WorkbenchSnapshot {
  readonly state: DevSessionState;
  themes: string[];
  templates: string[];
  catalogEntries: CatalogToolbarEntry[];
  diagnostics: Diagnostic[];
}

export function toCatalogToolbarEntries(
  primitives: readonly PrimitiveDefinition[],
): CatalogToolbarEntry[] {
  return primitives.map((def) => ({
    name: def.name,
    kind: def.kind,
    slots: def.slots,
    description: def.description,
    snippet:
      def.example ?? (def.slots === "none" ? `<${def.name} />` : `<${def.name}>...</${def.name}>`),
  }));
}

export function applyWorkbenchStatePatch(
  state: DevSessionState,
  patch: Record<string, unknown>,
): boolean {
  let requiresServerRefresh = false;
  if (
    (patch["sourceMode"] === "product" && state.hasProductEntry) ||
    patch["sourceMode"] === "showcase"
  ) {
    if (state.sourceMode !== patch["sourceMode"]) {
      state.sourceMode = patch["sourceMode"];
      requiresServerRefresh = true;
    }
  }
  if (typeof patch["theme"] === "string" || patch["theme"] === null) {
    const nextTheme = patch["theme"] ?? undefined;
    if (state.theme !== nextTheme) {
      state.theme = nextTheme;
      requiresServerRefresh = true;
    }
  }
  if (typeof patch["template"] === "string" || patch["template"] === null) {
    const nextTemplate = patch["template"] ?? undefined;
    if (state.template !== nextTemplate) {
      state.template = nextTemplate;
      requiresServerRefresh = true;
    }
  }
  if (patch["lang"] === "zh" || patch["lang"] === "en") {
    if (state.lang !== patch["lang"]) {
      state.lang = patch["lang"];
      requiresServerRefresh = true;
    }
  }
  if (patch["mode"] === "auto" || patch["mode"] === "light" || patch["mode"] === "dark") {
    state.mode = patch["mode"];
  }
  return requiresServerRefresh;
}
