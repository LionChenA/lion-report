/**
 * Minimal browser DOM & Web API structural types used exclusively by the pre-bundled client
 * runtime entrypoints (`src/core/behaviors/*.ts` and `src/core/dev/workbench-client.ts`).
 *
 * Keeps the repository's root `tsconfig.json` strictly on `"lib": ["ES2024"]` + `"types": ["node"]`
 * without leaking browser globals into server-side `src/core/*` modules or resorting to `any`.
 */

export interface MinimalDomEvent {
  readonly target: MinimalDomElement | null;
  readonly key?: string | undefined;
  preventDefault(): void;
}

export interface MinimalDomElement {
  readonly tagName: string;
  textContent: string | null;
  innerHTML: string;
  hidden: boolean;
  tabIndex: number;
  value?: string | undefined;
  readonly parentElement: MinimalDomElement | null;
  readonly children: ArrayLike<MinimalDomElement>;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  hasAttribute(name: string): boolean;
  closest(selector: string): MinimalDomElement | null;
  querySelector(selector: string): MinimalDomElement | null;
  querySelectorAll(selector: string): ArrayLike<MinimalDomElement>;
  appendChild(child: MinimalDomElement): MinimalDomElement;
  focus(): void;
  addEventListener(type: string, listener: (event: MinimalDomEvent) => void): void;
  attachShadow?(init: { readonly mode: "open" | "closed" }): MinimalShadowRoot;
}

export interface MinimalShadowRoot {
  innerHTML: string;
  querySelector(selector: string): MinimalDomElement | null;
  querySelectorAll(selector: string): ArrayLike<MinimalDomElement>;
}

export interface MinimalDocument {
  title: string;
  readonly documentElement: MinimalDomElement;
  readonly body: MinimalDomElement | null;
  createElement(tagName: string): MinimalDomElement;
  querySelector(selector: string): MinimalDomElement | null;
  querySelectorAll(selector: string): ArrayLike<MinimalDomElement>;
  addEventListener(type: string, listener: (event: MinimalDomEvent) => void): void;
}

export interface MinimalStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface MinimalEventSource {
  addEventListener(type: string, listener: (event: { readonly data: string }) => void): void;
  close(): void;
}

export interface MinimalBrowserGlobal {
  readonly document?: MinimalDocument | undefined;
  readonly localStorage?: MinimalStorage | undefined;
  readonly navigator?:
    | {
        readonly clipboard?:
          | {
              writeText(text: string): Promise<void>;
            }
          | undefined;
      }
    | undefined;
  readonly location?:
    | {
        reload(): void;
      }
    | undefined;
  readonly EventSource?: (new (url: string) => MinimalEventSource) | undefined;
  readonly customElements?:
    | {
        get(name: string): unknown;
        define(name: string, ctor: unknown): void;
      }
    | undefined;
  readonly HTMLElement?: (new () => MinimalDomElement) | undefined;
  fetch?(
    url: string,
    init?: {
      readonly method?: string;
      readonly headers?: Readonly<Record<string, string>>;
      readonly body?: string;
    },
  ): Promise<{ readonly ok: boolean; json(): Promise<unknown> }>;
  setTimeout(handler: () => void, timeoutMs: number): unknown;
}

export function getBrowserGlobal(): MinimalBrowserGlobal {
  return globalThis as unknown as MinimalBrowserGlobal;
}
