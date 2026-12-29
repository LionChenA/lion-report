import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { LionReportError } from "../errors.ts";
import type { ReportConfig } from "../types.ts";
import { isIgnoredOsMetadataFile } from "./allowlist.ts";
import {
  interpolateRegistryHeaders,
  parseRegistryIndex,
  sanitizeSourceForLockfile,
} from "./registry.ts";
import type { RegistryIndex, RegistryItem } from "./registry.ts";

export interface AssetFetchResponse {
  readonly ok: boolean;
  readonly status: number;
  readonly statusText?: string | undefined;
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export type AssetFetchFn = (
  url: string,
  init?: { readonly headers?: Readonly<Record<string, string>> | undefined },
) => Promise<AssetFetchResponse>;

export interface FetchedAssetFiles {
  /** Normalized source string safe to persist in `.lion-report/lock.json` (no secrets). */
  readonly source: string;
  /** Optional git ref / tag / branch recorded in `lock.json#resolvedRef`. */
  readonly resolvedRef?: string | undefined;
  /** Optional registry context used to resolve transitive `requires.components` and `defaultTheme`. */
  readonly registryContext?: ResolvedRegistryContext | undefined;
  /** Map of flat filename -> raw file bytes. */
  readonly files: ReadonlyMap<string, Uint8Array>;
}

export interface ResolvedRegistryContext {
  readonly index: RegistryIndex;
  readonly sourceLabel: string;
  readonly resolvedRef?: string | undefined;
  fetchItem(item: RegistryItem): Promise<FetchedAssetFiles>;
}

const DEFAULT_FETCH: AssetFetchFn = async (url, init) => {
  const res = await fetch(url, init?.headers ? { headers: init.headers } : undefined);
  return {
    ok: res.ok,
    status: res.status,
    statusText: res.statusText,
    text: () => res.text(),
    arrayBuffer: () => res.arrayBuffer(),
  };
};

const GITHUB_SHORTHAND_RE =
  /^github:([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?:\/([^@#\s]+))?(?:@([^\s#]+))?(?:#(@[a-z0-9-]+\/[a-z][a-z0-9-]*))?$/;
const SCOPED_ASSET_ID_RE = /^(@[a-z0-9-]+)\/([a-z][a-z0-9-]*)$/;

function isLocalPathRef(ref: string): boolean {
  return (
    ref.startsWith("file://") ||
    ref.startsWith("./") ||
    ref.startsWith("../") ||
    ref.startsWith("/") ||
    /^[A-Za-z]:[\\/]/.test(ref) ||
    ref === "." ||
    ref === ".."
  );
}

function joinUrl(base: string, rel: string): string {
  const normalizedBase = base.endsWith("/") ? base : `${base}/`;
  const normalizedRel = rel.replace(/^\/+/, "");
  return `${normalizedBase}${normalizedRel}`;
}

async function fetchTextOrThrow(
  fetcher: AssetFetchFn,
  url: string,
  headers: Readonly<Record<string, string>>,
  label: string,
): Promise<string> {
  let res: AssetFetchResponse;
  try {
    res = await fetcher(url, { headers });
  } catch (err) {
    throw new LionReportError({
      code: "registry-fetch-failed",
      exitCode: 3,
      message: `Network error fetching ${label} (${sanitizeSourceForLockfile(url)}): ${err instanceof Error ? err.message : String(err)}`,
      hint: "Check network connectivity and the registry URL.",
    });
  }
  if (!res.ok) {
    throw new LionReportError({
      code: res.status === 404 ? "asset-not-found" : "registry-fetch-failed",
      exitCode: res.status === 404 ? 2 : 3,
      message: `Failed to fetch ${label} (${sanitizeSourceForLockfile(url)}): HTTP ${String(res.status)}${res.statusText ? ` ${res.statusText}` : ""}`,
    });
  }
  return res.text();
}

async function fetchBytesOrThrow(
  fetcher: AssetFetchFn,
  url: string,
  headers: Readonly<Record<string, string>>,
  label: string,
): Promise<Uint8Array> {
  let res: AssetFetchResponse;
  try {
    res = await fetcher(url, { headers });
  } catch (err) {
    throw new LionReportError({
      code: "registry-fetch-failed",
      exitCode: 3,
      message: `Network error fetching ${label} (${sanitizeSourceForLockfile(url)}): ${err instanceof Error ? err.message : String(err)}`,
    });
  }
  if (!res.ok) {
    throw new LionReportError({
      code: res.status === 404 ? "asset-not-found" : "registry-fetch-failed",
      exitCode: res.status === 404 ? 2 : 3,
      message: `Failed to fetch ${label} (${sanitizeSourceForLockfile(url)}): HTTP ${String(res.status)}${res.statusText ? ` ${res.statusText}` : ""}`,
    });
  }
  return new Uint8Array(await res.arrayBuffer());
}

async function readLocalDirectoryFiles(dirPath: string): Promise<Map<string, Uint8Array>> {
  let entries;
  try {
    entries = await readdir(dirPath, { withFileTypes: true });
  } catch {
    throw new LionReportError({
      code: "asset-not-found",
      exitCode: 2,
      message: `Local asset directory not found: ${dirPath}`,
    });
  }

  const files = new Map<string, Uint8Array>();
  for (const entry of entries) {
    if (isIgnoredOsMetadataFile(entry.name)) {
      continue;
    }
    const fullPath = join(dirPath, entry.name);
    if (entry.isSymbolicLink() || entry.isDirectory() || !entry.isFile()) {
      // Preserve marker so the downstream allowlist review gate rejects subdirectories/symlinks cleanly
      throw new LionReportError({
        code: "disallowed-asset-file",
        exitCode: 1,
        message: `Disallowed non-file entry "${entry.name}" inside local asset directory ${dirPath}.`,
        hint: `Remove "${entry.name}". Shareable assets must be flat pure-data directories.`,
      });
    }
    files.set(entry.name, new Uint8Array(await readFile(fullPath)));
  }
  return files;
}

function createLocalRegistryContext(
  registryFilePath: string,
  index: RegistryIndex,
): ResolvedRegistryContext {
  const rootDir = dirname(registryFilePath);
  const ctx: ResolvedRegistryContext = {
    index,
    sourceLabel: registryFilePath,
    async fetchItem(item: RegistryItem): Promise<FetchedAssetFiles> {
      const itemDir = resolve(rootDir, item.path);
      const files = await readLocalDirectoryFiles(itemDir);
      return {
        source: `${registryFilePath}#${item.id}`,
        registryContext: ctx,
        files,
      };
    },
  };
  return ctx;
}

function createRemoteRegistryContext(options: {
  readonly registryUrl: string;
  readonly index: RegistryIndex;
  readonly fetcher: AssetFetchFn;
  readonly headers: Readonly<Record<string, string>>;
  readonly sourcePrefix: string;
  readonly resolvedRef?: string | undefined;
}): ResolvedRegistryContext {
  const baseUrl = options.registryUrl.replace(/\/registry\.json(?:\?.*)?$/i, "");
  const ctx: ResolvedRegistryContext = {
    index: options.index,
    sourceLabel: sanitizeSourceForLockfile(options.registryUrl),
    resolvedRef: options.resolvedRef,
    async fetchItem(item: RegistryItem): Promise<FetchedAssetFiles> {
      const itemBaseUrl = joinUrl(baseUrl, item.path);
      const files = new Map<string, Uint8Array>();
      for (const filename of item.files) {
        const fileUrl = joinUrl(itemBaseUrl, filename);
        const bytes = await fetchBytesOrThrow(
          options.fetcher,
          fileUrl,
          options.headers,
          `${item.id}/${filename}`,
        );
        files.set(filename, bytes);
      }
      return {
        source: sanitizeSourceForLockfile(`${options.sourcePrefix}#${item.id}`),
        resolvedRef: options.resolvedRef,
        registryContext: ctx,
        files,
      };
    },
  };
  return ctx;
}

function selectRegistryItem(
  index: RegistryIndex,
  requestedId: string | undefined,
  sourceLabel: string,
): RegistryItem {
  if (requestedId !== undefined) {
    const exact = index.items.find((item) => item.id === requestedId);
    if (exact !== undefined) return exact;
    throw new LionReportError({
      code: "asset-not-found",
      exitCode: 2,
      message: `Asset "${requestedId}" not found in registry ${sourceLabel}.`,
      hint: `Available items: ${index.items.map((i) => i.id).join(", ") || "(none)"}.`,
    });
  }
  if (index.items.length === 1 && index.items[0] !== undefined) {
    return index.items[0];
  }
  throw new LionReportError({
    code: "registry-item-required",
    exitCode: 2,
    message: `Registry ${sourceLabel} contains ${String(index.items.length)} items; specify an item ID (e.g. "<source>#@scope/name").`,
    hint: `Available items: ${index.items.map((i) => i.id).join(", ")}.`,
  });
}

export interface FetchAssetAddressOptions {
  readonly ref: string;
  readonly cwd: string;
  readonly registries?: ReportConfig["registries"] | undefined;
  readonly fetcher?: AssetFetchFn | undefined;
  readonly env?: Readonly<Record<string, string | undefined>> | undefined;
}

/**
 * Fetches an asset from any of the 4 `D-05` Verdict 5 address forms:
 * 1. Local directory or local `registry.json` (`./path`, `/abs/path`, `file://...`)
 * 2. GitHub shorthand (`github:<owner>/<repo>[/<subpath>][@<ref>][#@scope/name]`)
 * 3. Direct HTTPS URL (`https://.../registry.json[#@scope/name]`)
 * 4. Scoped namespace mapping (`@scope/name` resolved via `.lion-report/config.json#registries["@scope"]`)
 */
export async function fetchAssetFromAddress(
  options: FetchAssetAddressOptions,
): Promise<FetchedAssetFiles> {
  const fetcher = options.fetcher ?? DEFAULT_FETCH;
  const rawRef = options.ref.trim();
  if (rawRef.length === 0) {
    throw new LionReportError({
      code: "invalid-asset-address",
      exitCode: 2,
      message: "Asset address cannot be empty.",
    });
  }

  // Form 4: Scoped namespace (`@scope/name`) via project `config.json#registries`
  const scopedMatch = SCOPED_ASSET_ID_RE.exec(rawRef);
  if (scopedMatch !== null) {
    const scope = scopedMatch[1] ?? "";
    const slug = scopedMatch[2] ?? "";
    const entry = options.registries?.[scope];
    if (entry === undefined) {
      throw new LionReportError({
        code: "registry-not-configured",
        exitCode: 2,
        message: `No registry configured for scope "${scope}" in .lion-report/config.json#registries.`,
        hint: `Add "${scope}" to .lion-report/config.json "registries" or pass an explicit github:/https:/local path.`,
      });
    }

    const rawTemplateUrl = typeof entry === "string" ? entry : entry.url;
    const headers =
      typeof entry === "string" ? {} : interpolateRegistryHeaders(entry.headers, options.env);
    const expandedUrl = rawTemplateUrl
      .replaceAll("{name}", slug)
      .replaceAll("{scope}", scope)
      .replaceAll("{id}", rawRef);

    // Allow local path or file:// in registries for hermetic offline testing and enterprise mirrors
    if (isLocalPathRef(expandedUrl)) {
      const localTarget = expandedUrl.startsWith("file://")
        ? fileURLToPath(expandedUrl)
        : isAbsolute(expandedUrl)
          ? expandedUrl
          : resolve(options.cwd, expandedUrl);
      const localRegPath = localTarget.endsWith("registry.json")
        ? localTarget
        : join(localTarget, "registry.json");
      if (existsSync(localRegPath)) {
        const index = parseRegistryIndex(await readFile(localRegPath, "utf8"), localRegPath);
        const ctx = createLocalRegistryContext(localRegPath, index);
        const item = selectRegistryItem(index, rawRef, localRegPath);
        const fetched = await ctx.fetchItem(item);
        return {
          ...fetched,
          source: rawRef,
        };
      }
      const files = await readLocalDirectoryFiles(localTarget);
      return { source: rawRef, files };
    }

    const registryUrl = expandedUrl.endsWith(".json")
      ? expandedUrl
      : joinUrl(expandedUrl, "registry.json");
    const indexText = await fetchTextOrThrow(fetcher, registryUrl, headers, `${scope} registry`);
    const index = parseRegistryIndex(indexText, sanitizeSourceForLockfile(registryUrl));
    const ctx = createRemoteRegistryContext({
      registryUrl,
      index,
      fetcher,
      headers,
      sourcePrefix: sanitizeSourceForLockfile(registryUrl),
    });
    const item = selectRegistryItem(index, rawRef, sanitizeSourceForLockfile(registryUrl));
    const fetched = await ctx.fetchItem(item);
    return {
      ...fetched,
      source: rawRef,
    };
  }

  // Form 2: GitHub shorthand (`github:<owner>/<repo>[/<subpath>][@<ref>][#@scope/name]`)
  const ghMatch = GITHUB_SHORTHAND_RE.exec(rawRef);
  if (ghMatch !== null) {
    const owner = ghMatch[1] ?? "";
    const repo = ghMatch[2] ?? "";
    const subpath = ghMatch[3]?.replace(/^\/+|\/+$/g, "");
    const gitRef = ghMatch[4] ?? "main";
    const hashItemId = ghMatch[5];
    const baseRawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(gitRef)}`;
    const registryUrl = joinUrl(baseRawUrl, "registry.json");
    const indexText = await fetchTextOrThrow(
      fetcher,
      registryUrl,
      {},
      `github:${owner}/${repo}@${gitRef}/registry.json`,
    );
    const index = parseRegistryIndex(indexText, registryUrl);
    const sourcePrefix = `github:${owner}/${repo}@${gitRef}`;
    const ctx = createRemoteRegistryContext({
      registryUrl,
      index,
      fetcher,
      headers: {},
      sourcePrefix,
      resolvedRef: gitRef,
    });

    let item: RegistryItem;
    if (hashItemId !== undefined) {
      item = selectRegistryItem(index, hashItemId, sourcePrefix);
    } else if (subpath !== undefined && subpath.length > 0) {
      const byPath = index.items.find(
        (candidate) => candidate.path === subpath || candidate.path.endsWith(`/${subpath}`),
      );
      if (byPath === undefined) {
        throw new LionReportError({
          code: "asset-not-found",
          exitCode: 2,
          message: `No registry item at path "${subpath}" in ${sourcePrefix}.`,
        });
      }
      item = byPath;
    } else {
      item = selectRegistryItem(index, undefined, sourcePrefix);
    }
    return ctx.fetchItem(item);
  }

  // Form 3: Direct HTTPS URL (`https://.../registry.json[#@scope/name]`)
  if (/^https?:\/\//i.test(rawRef)) {
    const hashIdx = rawRef.indexOf("#");
    const urlPart = hashIdx >= 0 ? rawRef.slice(0, hashIdx) : rawRef;
    const itemId = hashIdx >= 0 ? rawRef.slice(hashIdx + 1) : undefined;
    const registryUrl = urlPart.endsWith(".json") ? urlPart : joinUrl(urlPart, "registry.json");
    const indexText = await fetchTextOrThrow(fetcher, registryUrl, {}, "remote registry");
    const index = parseRegistryIndex(indexText, sanitizeSourceForLockfile(registryUrl));
    const sanitizedUrl = sanitizeSourceForLockfile(registryUrl);
    const ctx = createRemoteRegistryContext({
      registryUrl,
      index,
      fetcher,
      headers: {},
      sourcePrefix: sanitizedUrl,
    });
    const item = selectRegistryItem(index, itemId, sanitizedUrl);
    return ctx.fetchItem(item);
  }

  // Form 1: Local directory or local `registry.json[#@scope/name]`
  const hashIdx = rawRef.indexOf("#");
  const pathPart = hashIdx >= 0 ? rawRef.slice(0, hashIdx) : rawRef;
  const itemId = hashIdx >= 0 ? rawRef.slice(hashIdx + 1) : undefined;
  const localPath = pathPart.startsWith("file://")
    ? fileURLToPath(pathPart)
    : isAbsolute(pathPart)
      ? pathPart
      : resolve(options.cwd, pathPart);

  let info;
  try {
    info = await stat(localPath);
  } catch {
    throw new LionReportError({
      code: "asset-not-found",
      exitCode: 2,
      message: `Local asset path not found: ${localPath}`,
      hint: "Provide a valid local directory, registry.json path, github:owner/repo, https:// URL, or configured @scope/name.",
    });
  }

  if (info.isFile()) {
    const index = parseRegistryIndex(await readFile(localPath, "utf8"), localPath);
    const ctx = createLocalRegistryContext(localPath, index);
    const item = selectRegistryItem(index, itemId, localPath);
    return ctx.fetchItem(item);
  }

  // Directory: if it contains `registry.json` (and no `manifest.json`), treat as a local registry root
  const maybeRegistry = join(localPath, "registry.json");
  const maybeManifest = join(localPath, "manifest.json");
  if (existsSync(maybeRegistry) && !existsSync(maybeManifest)) {
    const index = parseRegistryIndex(await readFile(maybeRegistry, "utf8"), maybeRegistry);
    const ctx = createLocalRegistryContext(maybeRegistry, index);
    const item = selectRegistryItem(index, itemId, maybeRegistry);
    return ctx.fetchItem(item);
  }

  const files = await readLocalDirectoryFiles(localPath);
  return {
    source: localPath,
    files,
  };
}
