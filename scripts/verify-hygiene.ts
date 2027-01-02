/**
 * Per-Plugin Physical Storage Accounting Ledger (`USS / PSS` + 4 KiB Physical Blocks) &
 * Production Dependency Hygiene Gate (`scripts/verify-hygiene.ts`).
 *
 * Scans ONLY the production dependency graph (`pnpm list --prod --depth Infinity --json`),
 * deduplicating physical files by `(stat.dev, stat.ino)`:
 *   1. Enforces `0` orphan/unclaimed production dependencies and `0` banned direct root deps.
 *   2. Enforces `0` banned redundant/umbrella packages (including transitive `postcss` outside
 *      `lion-report:vite-toolchain`) & strict regex-allowlisted `.node` binaries inside
 *      `lion-report:vite-toolchain` (`0` native binaries in all other units).
 *   3. Verifies exact integer `PSS` conservation: `sum(owner.pssAllocatedBytes) === totalAllocatedBytes`.
 *   4. Emits a per-plugin physical storage breakdown (and `--json` / `$GITHUB_STEP_SUMMARY` output).
 */
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, lstatSync, readFileSync, readdirSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BANNED_CORE_PRODUCTION_PACKAGES,
  BANNED_DIRECT_ROOT_PACKAGES,
  CORE_STORAGE_LEDGER_DESCRIPTORS,
  VITE_TOOLCHAIN_ALLOWED_NATIVE_PACKAGE_RE,
  VITE_TOOLCHAIN_UNIT_ID,
} from "../src/core/plugins/ledger-metadata.ts";
import type { PluginStorageDescriptor } from "../src/core/plugins/ledger-metadata.ts";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const NATIVE_BINARY_EXTENSIONS = new Set([".node", ".dylib", ".so", ".dll"]);
const BLOCK_BYTES = 4096;

interface PnpmDepNode {
  readonly from?: string;
  readonly version: string;
  readonly path: string;
  readonly dependencies?: Readonly<Record<string, PnpmDepNode>>;
}

interface PnpmListProject {
  readonly name: string;
  readonly version: string;
  readonly path: string;
  readonly dependencies?: Readonly<Record<string, PnpmDepNode>>;
}

interface PhysicalFileRecord {
  readonly key: string;
  readonly samplePath: string;
  readonly packageName: string;
  readonly rawPackageName: string;
  readonly logicalBytes: number;
  readonly allocatedBytes: number;
  readonly isNativeBinary: boolean;
  readonly owners: Set<string>;
}

export interface OwnerLedgerSummary {
  readonly id: string;
  readonly kind: string;
  readonly packagesCount: number;
  readonly filesCount: number;
  readonly logicalBytes: number;
  readonly allocatedBytes: number;
  readonly blockOverheadPct: number;
  readonly ussLogicalBytes: number;
  readonly ussAllocatedBytes: number;
  readonly pssLogicalBytes: number;
  readonly pssAllocatedBytes: number;
  readonly nativeBinaries: readonly string[];
}

function queryProductionDependencyGraph(): readonly PnpmListProject[] {
  const isWin = process.platform === "win32";
  const result = spawnSync(
    isWin ? "pnpm.cmd" : "pnpm",
    ["list", "--prod", "--depth", "Infinity", "--json"],
    {
      cwd: REPO_ROOT,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      shell: isWin,
      env: {
        ...process.env,
        npm_config_manage_package_manager_versions: "false",
      },
    },
  );
  if (result.status !== 0) {
    throw new Error(
      `pnpm list --prod failed (exit ${String(result.status)}): ${result.stderr || result.stdout}`,
    );
  }
  return JSON.parse(result.stdout) as readonly PnpmListProject[];
}

function computeAllocatedBytes(stat: {
  readonly size: number;
  readonly blocks?: number | undefined;
}): number {
  if (stat.size === 0) {
    return 0;
  }
  if (typeof stat.blocks === "number" && stat.blocks > 0) {
    return stat.blocks * 512;
  }
  return Math.ceil(stat.size / BLOCK_BYTES) * BLOCK_BYTES;
}

function isNativeBinaryFile(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  const ext = extname(lower);
  if (NATIVE_BINARY_EXTENSIONS.has(ext)) {
    return true;
  }
  return /\.so\.\d+$/.test(lower);
}

function scanDirectoryPhysicalFiles(
  dirPath: string,
  packageName: string,
  rawPackageName: string,
  ownerId: string,
  fileLedger: Map<string, PhysicalFileRecord>,
): void {
  if (!existsSync(dirPath)) {
    return;
  }
  const rootStat = lstatSync(dirPath);
  if (rootStat.isSymbolicLink()) {
    return;
  }
  if (rootStat.isFile()) {
    recordSingleFile(dirPath, rootStat, packageName, rawPackageName, ownerId, fileLedger);
    return;
  }
  if (!rootStat.isDirectory()) {
    return;
  }

  const stack: string[] = [dirPath];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) continue;
    const entries = readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === "node_modules" || entry.name === ".DS_Store") {
        continue;
      }
      const fullPath = join(current, entry.name);
      const st = lstatSync(fullPath);
      if (st.isSymbolicLink()) {
        continue;
      }
      if (st.isDirectory()) {
        stack.push(fullPath);
      } else if (st.isFile()) {
        recordSingleFile(fullPath, st, packageName, rawPackageName, ownerId, fileLedger);
      }
    }
  }
}

function recordSingleFile(
  fullPath: string,
  st: {
    readonly dev: number;
    readonly ino: number;
    readonly size: number;
    readonly blocks?: number;
  },
  packageName: string,
  rawPackageName: string,
  ownerId: string,
  fileLedger: Map<string, PhysicalFileRecord>,
): void {
  const key = st.dev !== 0 || st.ino !== 0 ? `${String(st.dev)}:${String(st.ino)}` : fullPath;
  const existing = fileLedger.get(key);
  if (existing !== undefined) {
    existing.owners.add(ownerId);
    return;
  }
  fileLedger.set(key, {
    key,
    samplePath: fullPath,
    packageName,
    rawPackageName,
    logicalBytes: st.size,
    allocatedBytes: computeAllocatedBytes(st),
    isNativeBinary: isNativeBinaryFile(fullPath),
    owners: new Set([ownerId]),
  });
}

function collectReachablePackages(
  rootDeps: Readonly<Record<string, PnpmDepNode>>,
  seedPackageNames: readonly string[],
): Map<string, { readonly name: string; readonly version: string; readonly path: string }> {
  const visitedByPath = new Map<
    string,
    { readonly name: string; readonly version: string; readonly path: string }
  >();
  const queue: Array<readonly [string, PnpmDepNode]> = [];

  for (const pkgName of seedPackageNames) {
    const node = rootDeps[pkgName];
    if (node !== undefined) {
      queue.push([pkgName, node]);
    }
  }

  while (queue.length > 0) {
    const item = queue.pop();
    if (item === undefined) continue;
    const [name, node] = item;
    if (visitedByPath.has(node.path)) {
      continue;
    }
    visitedByPath.set(node.path, { name, version: node.version, path: node.path });
    if (node.dependencies !== undefined) {
      for (const [childName, childNode] of Object.entries(node.dependencies)) {
        if (!visitedByPath.has(childNode.path)) {
          queue.push([childName, childNode]);
        }
      }
    }
  }

  return visitedByPath;
}

function formatMiB(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

function distributeProportional(total: number, owners: readonly string[]): Map<string, number> {
  const shares = new Map<string, number>();
  if (owners.length === 0) return shares;
  if (owners.includes("lion-report:kernel")) {
    for (const id of owners) {
      shares.set(id, id === "lion-report:kernel" ? total : 0);
    }
    return shares;
  }
  const sorted = [...owners].sort();
  const base = Math.floor(total / sorted.length);
  const remainder = total - base * sorted.length;
  for (let i = 0; i < sorted.length; i += 1) {
    const id = sorted[i];
    if (id !== undefined) {
      shares.set(id, base + (i < remainder ? 1 : 0));
    }
  }
  return shares;
}

function isAllowedNativeBinaryRecord(rec: PhysicalFileRecord): boolean {
  if (extname(rec.samplePath).toLowerCase() !== ".node") {
    return false;
  }
  if (rec.owners.size !== 1 || !rec.owners.has(VITE_TOOLCHAIN_UNIT_ID)) {
    return false;
  }
  return VITE_TOOLCHAIN_ALLOWED_NATIVE_PACKAGE_RE.test(rec.rawPackageName);
}

function runHygieneAudit(): void {
  const distRoot = join(REPO_ROOT, "dist");
  if (!existsSync(distRoot)) {
    throw new Error(
      'Compiled dist/ directory is missing. Run "pnpm build:pkg" before "scripts/verify-hygiene.ts" (or run "pnpm verify:hygiene").',
    );
  }
  const emitJson = process.argv.includes("--json");

  const pkgJson = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")) as {
    readonly dependencies?: Readonly<Record<string, string>>;
  };
  const directDeps = Object.keys(pkgJson.dependencies ?? {}).sort();

  // 0. Direct root dependency ban (`postcss` must never be declared directly in root `package.json`)
  const bannedDirect = directDeps.filter((dep) => BANNED_DIRECT_ROOT_PACKAGES.has(dep));
  if (bannedDirect.length > 0) {
    throw new Error(
      `Banned direct production dependencies in root package.json: ${bannedDirect.join(", ")}.`,
    );
  }

  const descriptors: PluginStorageDescriptor[] = [...CORE_STORAGE_LEDGER_DESCRIPTORS];

  // 1. Orphan direct dependency check
  const claimedDirect = new Map<string, string>();
  for (const desc of descriptors) {
    for (const pkg of desc.ownedPackages) {
      const prior = claimedDirect.get(pkg);
      if (prior !== undefined) {
        throw new Error(
          `Direct dependency "${pkg}" is double-claimed by "${prior}" and "${desc.id}".`,
        );
      }
      claimedDirect.set(pkg, desc.id);
    }
  }

  const orphanDeps = directDeps.filter((dep) => !claimedDirect.has(dep));
  if (orphanDeps.length > 0) {
    throw new Error(
      `Orphan/unaccounted production dependencies in root package.json: ${orphanDeps.join(", ")}. Assign each to a plugin in src/core/plugins/ledger-metadata.ts.`,
    );
  }

  // 2. Query production graph (`--prod` only; excludes all `devDependencies`)
  const projects = queryProductionDependencyGraph();
  const rootProject = projects.find((p) => p.name === "lion-report") ?? projects[0];
  if (rootProject === undefined) {
    throw new Error("pnpm list --prod returned no root lion-report project.");
  }
  const rootDeps = rootProject.dependencies ?? {};

  const fileLedger = new Map<string, PhysicalFileRecord>();
  const ownerPackageCounts = new Map<string, number>();
  const bannedFound = new Set<string>();

  for (const desc of descriptors) {
    const reachable = collectReachablePackages(rootDeps, desc.ownedPackages);
    ownerPackageCounts.set(desc.id, reachable.size);

    for (const pkg of reachable.values()) {
      if (BANNED_CORE_PRODUCTION_PACKAGES.has(pkg.name)) {
        bannedFound.add(`${pkg.name}@${pkg.version} (via ${desc.id})`);
      }
      if (pkg.name === "postcss" && desc.id !== VITE_TOOLCHAIN_UNIT_ID) {
        bannedFound.add(
          `${pkg.name}@${pkg.version} (disallowed outside ${VITE_TOOLCHAIN_UNIT_ID}, found via ${desc.id})`,
        );
      }
      scanDirectoryPhysicalFiles(
        pkg.path,
        `${pkg.name}@${pkg.version}`,
        pkg.name,
        desc.id,
        fileLedger,
      );
    }

    for (const relOwnedPath of desc.ownedPaths) {
      scanDirectoryPhysicalFiles(
        join(REPO_ROOT, relOwnedPath),
        `self:${relOwnedPath}`,
        `self:${relOwnedPath}`,
        desc.id,
        fileLedger,
      );
    }
  }

  // Verify 100% of compiled `dist/` files are claimed by exactly 1 unit (zero gaps, zero double-claims)
  {
    const claimedSelfPaths = new Map<string, readonly string[]>();
    for (const rec of fileLedger.values()) {
      if (rec.packageName.startsWith("self:")) {
        claimedSelfPaths.set(rec.samplePath, [...rec.owners]);
      }
    }
    const unclaimedDist: string[] = [];
    const doubleClaimedDist: string[] = [];
    const distStack: string[] = [distRoot];
    while (distStack.length > 0) {
      const cur = distStack.pop();
      if (cur === undefined) continue;
      for (const ent of readdirSync(cur, { withFileTypes: true })) {
        if (ent.name === ".DS_Store") continue;
        const fp = join(cur, ent.name);
        if (ent.isDirectory()) {
          distStack.push(fp);
        } else if (ent.isFile()) {
          const owners = claimedSelfPaths.get(fp);
          if (owners === undefined || owners.length === 0) {
            unclaimedDist.push(fp);
          } else if (owners.length > 1) {
            doubleClaimedDist.push(`${fp} (${owners.join(", ")})`);
          }
        }
      }
    }
    if (unclaimedDist.length > 0) {
      throw new Error(
        `Unclaimed compiled dist/ files missing from ledger-metadata.ts ownedPaths:\n  ${unclaimedDist.join("\n  ")}`,
      );
    }
    if (doubleClaimedDist.length > 0) {
      throw new Error(
        `Double-claimed dist/ files in ledger-metadata.ts ownedPaths:\n  ${doubleClaimedDist.join("\n  ")}`,
      );
    }
  }

  // Also include any M3 workspace plugins under `packages/*` if present
  for (const wsProj of projects) {
    if (wsProj.name === "lion-report") continue;
    const wsId = wsProj.name;
    descriptors.push({
      id: wsId,
      kind: "external-plugin",
      description: `Workspace plugin ${wsProj.name}@${wsProj.version}`,
      ownedPackages: Object.keys(wsProj.dependencies ?? {}),
      ownedPaths: [],
    });
    const reachable = collectReachablePackages(
      wsProj.dependencies ?? {},
      Object.keys(wsProj.dependencies ?? {}),
    );
    ownerPackageCounts.set(wsId, reachable.size);
    for (const pkg of reachable.values()) {
      if (pkg.name === "postcss") {
        bannedFound.add(`${pkg.name}@${pkg.version} (disallowed in workspace plugin ${wsId})`);
      }
      scanDirectoryPhysicalFiles(
        pkg.path,
        `${pkg.name}@${pkg.version}`,
        pkg.name,
        wsId,
        fileLedger,
      );
    }
    scanDirectoryPhysicalFiles(
      join(wsProj.path, "dist"),
      `self:${wsId}`,
      `self:${wsId}`,
      wsId,
      fileLedger,
    );
  }

  // 3. Aggregate USS / PSS / Logical / Allocated 4K Blocks per owner
  const acc = new Map<
    string,
    {
      filesCount: number;
      logicalBytes: number;
      allocatedBytes: number;
      ussLogicalBytes: number;
      ussAllocatedBytes: number;
      pssLogicalBytes: number;
      pssAllocatedBytes: number;
      nativeBinaries: string[];
    }
  >();

  for (const desc of descriptors) {
    acc.set(desc.id, {
      filesCount: 0,
      logicalBytes: 0,
      allocatedBytes: 0,
      ussLogicalBytes: 0,
      ussAllocatedBytes: 0,
      pssLogicalBytes: 0,
      pssAllocatedBytes: 0,
      nativeBinaries: [],
    });
  }

  let totalLogicalBytes = 0;
  let totalAllocatedBytes = 0;
  let totalNativeBinariesCount = 0;
  const strictNativeViolations: string[] = [];

  for (const rec of fileLedger.values()) {
    totalLogicalBytes += rec.logicalBytes;
    totalAllocatedBytes += rec.allocatedBytes;
    const allowedNative = rec.isNativeBinary && isAllowedNativeBinaryRecord(rec);
    if (rec.isNativeBinary) {
      totalNativeBinariesCount += 1;
    }
    const ownerList = [...rec.owners];
    const pssLogicalShares = distributeProportional(rec.logicalBytes, ownerList);
    const pssAllocShares = distributeProportional(rec.allocatedBytes, ownerList);

    for (const ownerId of ownerList) {
      const bucket = acc.get(ownerId);
      if (bucket === undefined) continue;
      bucket.filesCount += 1;
      bucket.logicalBytes += rec.logicalBytes;
      bucket.allocatedBytes += rec.allocatedBytes;
      if (ownerList.length === 1) {
        bucket.ussLogicalBytes += rec.logicalBytes;
        bucket.ussAllocatedBytes += rec.allocatedBytes;
      }
      bucket.pssLogicalBytes += pssLogicalShares.get(ownerId) ?? 0;
      bucket.pssAllocatedBytes += pssAllocShares.get(ownerId) ?? 0;
      if (rec.isNativeBinary) {
        bucket.nativeBinaries.push(`${rec.packageName}: ${rec.samplePath}`);
        if (!allowedNative) {
          strictNativeViolations.push(`${ownerId} -> ${rec.packageName} (${rec.samplePath})`);
        }
      }
    }
  }

  const summaries: OwnerLedgerSummary[] = descriptors.map((desc) => {
    const b = acc.get(desc.id);
    const logical = b?.logicalBytes ?? 0;
    const allocated = b?.allocatedBytes ?? 0;
    const overheadPct =
      logical > 0 ? Number((((allocated - logical) / logical) * 100).toFixed(1)) : 0;
    return {
      id: desc.id,
      kind: desc.kind,
      packagesCount: ownerPackageCounts.get(desc.id) ?? 0,
      filesCount: b?.filesCount ?? 0,
      logicalBytes: logical,
      allocatedBytes: allocated,
      blockOverheadPct: overheadPct,
      ussLogicalBytes: b?.ussLogicalBytes ?? 0,
      ussAllocatedBytes: b?.ussAllocatedBytes ?? 0,
      pssLogicalBytes: b?.pssLogicalBytes ?? 0,
      pssAllocatedBytes: b?.pssAllocatedBytes ?? 0,
      nativeBinaries: b?.nativeBinaries ?? [],
    };
  });

  // 4. Verify exact PSS conservation invariant
  const sumPssLogical = summaries.reduce((s, item) => s + item.pssLogicalBytes, 0);
  const sumPssAllocated = summaries.reduce((s, item) => s + item.pssAllocatedBytes, 0);
  if (sumPssLogical !== totalLogicalBytes || sumPssAllocated !== totalAllocatedBytes) {
    throw new Error(
      `Storage ledger conservation failure: sum(PSS)=(${String(sumPssLogical)}, ${String(sumPssAllocated)}) != deduplicated total=(${String(totalLogicalBytes)}, ${String(totalAllocatedBytes)})`,
    );
  }

  if (bannedFound.size > 0) {
    throw new Error(
      `Banned redundant/heavy packages detected in production dependency graph: ${[...bannedFound].join(", ")}`,
    );
  }

  if (strictNativeViolations.length > 0) {
    throw new Error(
      `Unapproved native binary files detected in production dependency graph:\n  ${strictNativeViolations.join("\n  ")}`,
    );
  }

  if (emitJson) {
    process.stdout.write(
      `${JSON.stringify({ totalFiles: fileLedger.size, totalLogicalBytes, totalAllocatedBytes, totalNativeBinariesCount, owners: summaries }, null, 2)}\n`,
    );
    return;
  }

  const mdLines: string[] = [
    "### Per-Plugin Physical Storage Ledger",
    "",
    "| Plugin / Unit | Packages | Files | Logical Size | Physical (4K Blocks) | Block Slack | USS (Marginal) | PSS (Attributed) | Native Bins |",
    "|---|---:|---:|---:|---:|---:|---:|---:|---:|",
  ];

  for (const row of summaries) {
    mdLines.push(
      `| \`${row.id}\` | ${String(row.packagesCount)} | ${String(row.filesCount)} | ${formatMiB(row.logicalBytes)} | ${formatMiB(row.allocatedBytes)} | +${String(row.blockOverheadPct)}% | ${formatMiB(row.ussAllocatedBytes)} | ${formatMiB(row.pssAllocatedBytes)} | ${String(row.nativeBinaries.length)} |`,
    );
  }
  mdLines.push(
    `| **Deduplicated Total** | — | **${String(fileLedger.size)}** | **${formatMiB(totalLogicalBytes)}** | **${formatMiB(totalAllocatedBytes)}** | — | — | **${formatMiB(sumPssAllocated)}** | **${String(totalNativeBinariesCount)}** |`,
  );

  const reportText = `${mdLines.join("\n")}\n`;
  process.stdout.write(reportText);

  const stepSummaryPath = process.env["GITHUB_STEP_SUMMARY"];
  if (stepSummaryPath !== undefined && stepSummaryPath.length > 0) {
    appendFileSync(stepSummaryPath, `\n${reportText}`, "utf8");
  }
}

runHygieneAudit();
