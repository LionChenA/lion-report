import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

export interface SatteriProcessorOptions {
  readonly mdastPlugins?: unknown[] | undefined;
  readonly hastPlugins?: unknown[] | undefined;
  readonly features?: Record<string, boolean> | undefined;
}

export interface SatteriProcessorInstance {
  readonly name: string;
  readonly options: object;
  createRenderer(shared: object): Promise<{
    render(
      content: string,
      opts?: { fileURL?: URL; frontmatter?: Record<string, unknown> },
    ): Promise<{
      code: string;
      metadata: {
        headings: { depth: number; slug: string; text: string }[];
        localImagePaths: string[];
        remoteImagePaths: string[];
        frontmatter: Record<string, unknown>;
      };
    }>;
  }>;
  createMdxRenderer?(
    shared: object,
    mdx: object,
  ): Promise<{
    process(
      content: string,
      filePath: string,
      frontmatter: Record<string, unknown>,
    ): Promise<{
      code: string;
      astroMetadata: {
        hydratedComponents: {
          exportName: string;
          localName: string;
          specifier: string;
          resolvedPath: string;
        }[];
        clientOnlyComponents: {
          exportName: string;
          localName: string;
          specifier: string;
          resolvedPath: string;
        }[];
        serverComponents: {
          exportName: string;
          localName: string;
          specifier: string;
          resolvedPath: string;
        }[];
        scripts: unknown[];
        propagation: string;
        containsHead: boolean;
        pageOptions: object;
      };
    }>;
  }>;
}

type SatteriFactory = (opts?: SatteriProcessorOptions) => SatteriProcessorInstance;

let factoryPromise: Promise<SatteriFactory> | undefined;

// Sätteri is Astro 7's default Markdown processor but pnpm isolation blocks direct import; resolve via Astro's own deps.
export function loadSatteriFactory(): Promise<SatteriFactory> {
  factoryPromise ??= (async () => {
    const requireFromAstro = createRequire(fileURLToPath(import.meta.resolve("astro")));
    const satteriPath = requireFromAstro.resolve("@astrojs/markdown-satteri");
    const module: { satteri: SatteriFactory } = await import(pathToFileURL(satteriPath).href);
    return module.satteri;
  })();
  return factoryPromise;
}
