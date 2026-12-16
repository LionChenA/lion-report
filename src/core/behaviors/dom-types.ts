/**
 * Minimal browser DOM & Web API structural types used exclusively by the 5 pre-bundled L1
 * client behavior entrypoints (`src/core/behaviors/*.ts`).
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
  hidden: boolean;
  tabIndex: number;
  readonly parentElement: MinimalDomElement | null;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  hasAttribute(name: string): boolean;
  closest(selector: string): MinimalDomElement | null;
  querySelector(selector: string): MinimalDomElement | null;
  querySelectorAll(selector: string): ArrayLike<MinimalDomElement>;
  appendChild(child: MinimalDomElement): MinimalDomElement;
  focus(): void;
}

export interface MinimalDocument {
  title: string;
  readonly documentElement: MinimalDomElement;
  querySelectorAll(selector: string): ArrayLike<MinimalDomElement>;
  addEventListener(type: string, listener: (event: MinimalDomEvent) => void): void;
}

export interface MinimalStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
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
  setTimeout(handler: () => void, timeoutMs: number): unknown;
}

export function getBrowserGlobal(): MinimalBrowserGlobal {
  return globalThis as unknown as MinimalBrowserGlobal;
}
