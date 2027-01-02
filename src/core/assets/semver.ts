import { LionReportError } from "../errors.ts";
import type { Diagnostic } from "../types.ts";

export const CURRENT_LION_REPORT_VERSION = "0.1.0";
export const CURRENT_TOKEN_CONTRACT_VERSION = "0.1";

interface ParsedSemver {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly prerelease: readonly string[];
}

const SEMVER_RE =
  /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

export function parseSemver(raw: string): ParsedSemver | undefined {
  const match = SEMVER_RE.exec(raw.trim());
  if (match === null) {
    return undefined;
  }
  const majorStr = match[1];
  const minorStr = match[2];
  const patchStr = match[3];
  if (majorStr === undefined || minorStr === undefined || patchStr === undefined) {
    return undefined;
  }
  const prerelease = match[4] !== undefined ? match[4].split(".") : [];
  return {
    major: Number(majorStr),
    minor: Number(minorStr),
    patch: Number(patchStr),
    prerelease,
  };
}

export function compareSemver(a: ParsedSemver, b: ParsedSemver): number {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;
  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0;
  if (a.prerelease.length === 0) return 1;
  if (b.prerelease.length === 0) return -1;

  const len = Math.max(a.prerelease.length, b.prerelease.length);
  for (let i = 0; i < len; i += 1) {
    const ai = a.prerelease[i];
    const bi = b.prerelease[i];
    if (ai === undefined) return -1;
    if (bi === undefined) return 1;
    if (ai === bi) continue;
    const aNum = /^\d+$/.test(ai) ? Number(ai) : undefined;
    const bNum = /^\d+$/.test(bi) ? Number(bi) : undefined;
    if (aNum !== undefined && bNum !== undefined) return aNum - bNum;
    if (aNum !== undefined) return -1;
    if (bNum !== undefined) return 1;
    return ai < bi ? -1 : 1;
  }
  return 0;
}

function parsePartialVersion(raw: string):
  | {
      readonly major: number | "x";
      readonly minor: number | "x";
      readonly patch: number | "x";
    }
  | undefined {
  const cleaned = raw.trim().replace(/^v/, "");
  if (cleaned === "*" || cleaned === "x" || cleaned === "X" || cleaned === "") {
    return { major: "x", minor: "x", patch: "x" };
  }
  const parts = cleaned.split(".");
  if (parts.length > 3) return undefined;
  const parseSeg = (seg: string | undefined): number | "x" | undefined => {
    if (seg === undefined || seg === "*" || seg === "x" || seg === "X") return "x";
    const cleanSeg = seg.split("-")[0] ?? "";
    if (!/^(0|[1-9]\d*)$/.test(cleanSeg)) return undefined;
    return Number(cleanSeg);
  };
  const major = parseSeg(parts[0]);
  const minor = parseSeg(parts[1]);
  const patch = parseSeg(parts[2]);
  if (major === undefined || minor === undefined || patch === undefined) return undefined;
  return { major, minor, patch };
}

function evaluateToken(version: ParsedSemver, token: string): boolean {
  if (token === "*" || token === "x" || token === "X") {
    return true;
  }

  if (token.startsWith("^")) {
    const partial = parsePartialVersion(token.slice(1));
    if (partial === undefined || partial.major === "x") return partial !== undefined;
    const min: ParsedSemver = {
      major: partial.major,
      minor: partial.minor === "x" ? 0 : partial.minor,
      patch: partial.patch === "x" ? 0 : partial.patch,
      prerelease: [],
    };
    let upper: ParsedSemver;
    if (partial.major > 0) {
      upper = { major: partial.major + 1, minor: 0, patch: 0, prerelease: [] };
    } else if (partial.minor === "x") {
      upper = { major: 1, minor: 0, patch: 0, prerelease: [] };
    } else if (partial.minor > 0) {
      upper = { major: 0, minor: partial.minor + 1, patch: 0, prerelease: [] };
    } else if (partial.patch === "x") {
      upper = { major: 0, minor: 1, patch: 0, prerelease: [] };
    } else {
      upper = { major: 0, minor: 0, patch: partial.patch + 1, prerelease: [] };
    }
    return compareSemver(version, min) >= 0 && compareSemver(version, upper) < 0;
  }

  if (token.startsWith("~")) {
    const partial = parsePartialVersion(token.slice(1));
    if (partial === undefined || partial.major === "x") return partial !== undefined;
    const min: ParsedSemver = {
      major: partial.major,
      minor: partial.minor === "x" ? 0 : partial.minor,
      patch: partial.patch === "x" ? 0 : partial.patch,
      prerelease: [],
    };
    const upper: ParsedSemver =
      partial.minor === "x"
        ? { major: partial.major + 1, minor: 0, patch: 0, prerelease: [] }
        : { major: partial.major, minor: partial.minor + 1, patch: 0, prerelease: [] };
    return compareSemver(version, min) >= 0 && compareSemver(version, upper) < 0;
  }

  for (const op of [">=", "<=", ">", "<", "="] as const) {
    if (token.startsWith(op)) {
      const targetStr = token.slice(op.length).trim();
      const exact = parseSemver(targetStr);
      if (exact !== undefined) {
        const cmp = compareSemver(version, exact);
        if (op === ">=") return cmp >= 0;
        if (op === "<=") return cmp <= 0;
        if (op === ">") return cmp > 0;
        if (op === "<") return cmp < 0;
        return cmp === 0;
      }
      const partial = parsePartialVersion(targetStr);
      if (partial === undefined || partial.major === "x") return false;
      const floor: ParsedSemver = {
        major: partial.major,
        minor: partial.minor === "x" ? 0 : partial.minor,
        patch: partial.patch === "x" ? 0 : partial.patch,
        prerelease: [],
      };
      if (op === ">=") return compareSemver(version, floor) >= 0;
      if (op === "<") return compareSemver(version, floor) < 0;
      return false;
    }
  }

  const exact = parseSemver(token);
  if (exact !== undefined) {
    return compareSemver(version, exact) === 0;
  }

  const partial = parsePartialVersion(token);
  if (partial === undefined) return false;
  if (partial.major === "x") return true;
  if (version.major !== partial.major) return false;
  if (partial.minor === "x") return true;
  if (version.minor !== partial.minor) return false;
  if (partial.patch === "x") return true;
  return version.patch === partial.patch;
}

/** Pure-JS SemVer range evaluator supporting `||`, space-separated intersections, `^`, `~`, comparators, and `x`/`*`. */
export function satisfiesSemverRange(versionStr: string, rangeStr: string): boolean {
  const version = parseSemver(versionStr);
  if (version === undefined) return false;
  const trimmedRange = rangeStr.trim();
  if (trimmedRange.length === 0) return false;

  const orBranches = trimmedRange
    .split("||")
    .map((branch) => branch.trim())
    .filter((branch) => branch.length > 0);

  if (orBranches.length === 0) return false;

  return orBranches.some((branch) => {
    const normalized = branch.replace(/([><=~^])\s+/g, "$1");
    const tokens = normalized.split(/\s+/).filter((tok) => tok.length > 0);
    return tokens.length > 0 && tokens.every((tok) => evaluateToken(version, tok));
  });
}

export interface EngineSpec {
  readonly lionReport?: string | undefined;
  readonly tokenContract?: string | undefined;
}

export interface VerifyEnginesOptions {
  readonly label: string;
  readonly engines: EngineSpec;
  readonly file?: string | undefined;
  readonly currentVersion?: string | undefined;
  readonly currentTokenContract?: string | undefined;
  readonly ignoreEngines?: boolean | undefined;
}

/**
 * Enforces `engines.lionReport` and `engines.tokenContract` compatibility:
 * throws `engine-version-mismatch` (`exitCode: 2`), or returns non-blocking `warning` diagnostics
 * when `ignoreEngines === true`.
 */
export function verifyEngineCompatibility(options: VerifyEnginesOptions): readonly Diagnostic[] {
  const currentVersion = options.currentVersion ?? CURRENT_LION_REPORT_VERSION;
  const currentTokenContract = options.currentTokenContract ?? CURRENT_TOKEN_CONTRACT_VERSION;
  const problems: string[] = [];

  if (
    options.engines.lionReport !== undefined &&
    !satisfiesSemverRange(currentVersion, options.engines.lionReport)
  ) {
    problems.push(
      `requires lionReport "${options.engines.lionReport}" (current: "${currentVersion}")`,
    );
  }

  if (
    options.engines.tokenContract !== undefined &&
    options.engines.tokenContract !== currentTokenContract
  ) {
    problems.push(
      `requires tokenContract "${options.engines.tokenContract}" (current: "${currentTokenContract}")`,
    );
  }

  if (problems.length === 0) {
    return [];
  }

  const message = `${options.label} engine mismatch: ${problems.join("; ")}.`;
  const hint =
    "Upgrade lion-report / update the asset, or pass --ignore-engines to downgrade to a warning.";

  if (options.ignoreEngines === true) {
    return [
      {
        severity: "warning",
        code: "engine-version-mismatch",
        message,
        file: options.file,
        hint,
      },
    ];
  }

  throw new LionReportError({
    code: "engine-version-mismatch",
    exitCode: 2,
    message,
    hint,
    diagnostics: [
      {
        severity: "error",
        code: "engine-version-mismatch",
        message,
        file: options.file,
        hint,
      },
    ],
  });
}
