import { readFile } from "node:fs/promises";

export const VALID_SLOTS = new Set([
  "cover-minimal",
  "visual-anchor",
  "two-col-synthesis",
  "statement-focus",
  "split-table-backup",
]);

const SKIP_TRUTH_KEYS = new Set([
  "seed",
  "num_queries",
  "num_candidates",
  "n_resamples",
  "num_seeds",
  "num_folds",
  "train_size",
  "test_size",
  "num_docs",
  "num_spans",
  "span_dim",
  "seeds",
]);

export interface SpecDiagnostic {
  readonly code: string;
  readonly page: string;
  readonly message: string;
  readonly fix: string;
}

export interface ScriptTrack {
  readonly mode: string;
  readonly seconds: number;
  readonly words: number;
  readonly wpm: number;
  readonly text: string;
}

export interface ParsedPage {
  readonly number: number;
  readonly title: string;
  readonly goal: string;
  readonly slot: string | undefined;
  readonly onSlideWords: number;
  readonly zeroNumbers: boolean;
  readonly headline: string;
  readonly visual: string;
  readonly anchors: readonly string[];
  readonly onSlideText: string;
  readonly scripts: readonly ScriptTrack[];
  readonly qaCue: string;
}

export interface ParsedBackup {
  readonly id: string;
  readonly title: string;
  readonly bodyLines: readonly string[];
  readonly scriptText: string;
}

export interface ParsedSpec {
  readonly pages: readonly ParsedPage[];
  readonly backups: readonly ParsedBackup[];
}

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

export function collectTruthNumbers(val: JsonValue, acc: Set<string>): void {
  if (val === null || typeof val === "boolean" || typeof val === "string") return;
  if (typeof val === "number") {
    if (!Number.isInteger(val) && Number.isFinite(val)) {
      const abs = Math.abs(val);
      for (const n of [val, abs]) {
        acc.add(n.toFixed(4));
        acc.add(n.toFixed(3));
        acc.add(n.toFixed(2));
      }
    }
    return;
  }
  if (Array.isArray(val)) {
    for (const item of val) collectTruthNumbers(item, acc);
    return;
  }
  for (const [key, item] of Object.entries(val)) {
    if (!SKIP_TRUTH_KEYS.has(key)) collectTruthNumbers(item, acc);
  }
}

export function countVisibleWords(onSlideBlock: string): number {
  let cleaned = onSlideBlock.replace(/\*\(Builder note:[\s\S]*?\)\*/g, " ");
  cleaned = cleaned.replace(/`fig_[^`\s]+`|[A-Za-z0-9_/-]+\.(?:png|svg|jpg|pptx)/g, " ");
  cleaned = cleaned.replace(/^\s*-\s*\*\*[^*]+:\*\*/gm, " ");
  cleaned = cleaned.replace(/[`*_>#|()[\]]/g, " ");
  return cleaned.split(/\s+/).filter((w) => w.length > 0 && /[A-Za-z0-9\u4e00-\u9fff]/.test(w))
    .length;
}

function extractScripts(block: string, headerLine: string): ScriptTrack[] {
  const tracks: ScriptTrack[] = [];
  const pat =
    /\*\*(Short Script|Full Script|Speaker [Ss]cript)\s*\(([^)]*)\):\*\*\s*\n((?:>\s?.*\n?)+)/g;
  for (const match of block.matchAll(pat)) {
    const mode = match[1] ?? "Speaker Script";
    const meta = match[2] ?? "";
    const rawQuote = match[3] ?? "";
    const joined = rawQuote
      .trim()
      .split("\n")
      .map((ln) => ln.replace(/^>\s?/, "").trim())
      .filter((ln) => ln.length > 0)
      .join(" ");
    const words = joined.length > 0 ? joined.split(/\s+/).length : 0;
    let tm = /(\d+):(\d{2})/.exec(meta);
    if (!tm && mode.includes("Short")) tm = /Short\s+(\d+):(\d{2})/.exec(headerLine);
    if (!tm && mode.includes("Full")) tm = /Full\s+(\d+):(\d{2})/.exec(headerLine);
    if (!tm) tm = /(\d+):(\d{2})/.exec(headerLine);
    const seconds = tm ? Number(tm[1]) * 60 + Number(tm[2]) : 0;
    const wpm = seconds > 0 ? words / (seconds / 60) : 0;
    tracks.push({ mode, seconds, words, wpm, text: joined });
  }
  return tracks;
}

function extractOnSlideFields(onBody: string): {
  headline: string;
  visual: string;
  anchors: string[];
} {
  const headlineMatch = /-\s*\*\*Headline:\*\*\s*([^\n]+)/.exec(onBody);
  const visualMatch = /-\s*\*\*Visual([^\n]*)/.exec(onBody);
  const anchors: string[] = [];
  const lines = onBody.split("\n");
  let inAnchors = false;
  for (const ln of lines) {
    if (/^\s*-\s*\*\*Anchors?:\*\*/.test(ln)) {
      inAnchors = true;
      const inline = ln.replace(/^\s*-\s*\*\*Anchors?:\*\*\s*/, "").trim();
      if (inline.length > 0) anchors.push(inline);
      continue;
    }
    if (inAnchors) {
      const m = /^\s{2,}-\s+(.+)$/.exec(ln);
      if (m?.[1]) {
        anchors.push(m[1].trim());
      } else if (/^\s*-\s*\*\*/.test(ln) || ln.trim().length === 0) {
        if (/^\s*-\s*\*\*/.test(ln)) inAnchors = false;
      }
    }
  }
  return {
    headline: headlineMatch?.[1]?.trim() ?? "",
    visual: visualMatch?.[1]?.trim() ?? "",
    anchors,
  };
}

export function parseSlideSpec(mdText: string): ParsedSpec {
  const pages: ParsedPage[] = [];
  const chunks = mdText.split(/(?=^## Page \d+\s*[·:—-])/m);
  for (const chunk of chunks) {
    const hm = /^## Page (\d+)\s*[·:—-]\s*([^\n]+)/.exec(chunk);
    if (!hm) continue;
    const num = Number(hm[1]);
    const headerRest = (hm[2] ?? "").trim();
    const gm = /\*\*Communication Goal:\*\*\s*([^\n]+)/.exec(chunk);
    const sm = /\*\*Layout Slot:\*\*\s*`?([a-z0-9-]+)`?/.exec(chunk);
    const om =
      /\*\*On-Slide([^*\n]*)\*\*([\s\S]*?)(?=\n\*\*(?:Short Script|Full Script|Speaker [Ss]cript|Q&A Cue|Restraint)|$)/.exec(
        chunk,
      );
    const onHdr = om?.[1] ?? "";
    const onBody = (om?.[2] ?? "").trim();
    const rm = /\*\*Restraint:\*\*\s*([^\n]+)/.exec(chunk);
    const restraintTxt = `${onHdr} ${rm?.[1] ?? ""}`.toUpperCase();
    const qm = /\*\*Q&A Cue[^*]*:\*\*\s*([^\n]+)/.exec(chunk);
    const fields = extractOnSlideFields(onBody);
    pages.push({
      number: num,
      title: headerRest,
      goal: gm?.[1]?.trim() ?? "",
      slot: sm?.[1]?.trim(),
      onSlideWords: countVisibleWords(onBody),
      zeroNumbers:
        restraintTxt.includes("ZERO NUMBERS") || restraintTxt.includes("ZERO RESULT NUMBERS"),
      headline: fields.headline || headerRest.replace(/\*\([^)]*\)\*/g, "").trim(),
      visual: fields.visual,
      anchors: fields.anchors,
      onSlideText: onBody,
      scripts: extractScripts(chunk, headerRest),
      qaCue: qm?.[1]?.trim() ?? "",
    });
  }

  const backups: ParsedBackup[] = [];
  const backupChunks = mdText.split(/(?=^### Backup B\d+\s*[·:—-])/m);
  for (const bChunk of backupChunks) {
    const bm = /^### Backup (B\d+)\s*[·:—-]\s*([^\n]+)/.exec(bChunk);
    if (!bm) continue;
    const id = bm[1] ?? "B1";
    const title = (bm[2] ?? "").trim();
    const scriptM =
      /\*\*(?:Q&A Script|Speaker [Ss]cript)\s*\([^)]*\):\*\*\s*\n((?:>\s?.*\n?)+)/.exec(bChunk);
    const scriptText = scriptM?.[1]
      ? scriptM[1]
          .trim()
          .split("\n")
          .map((ln) => ln.replace(/^>\s?/, "").trim())
          .filter((ln) => ln.length > 0)
          .join(" ")
      : "";
    const bodyLines = bChunk
      .split("\n")
      .slice(1)
      .filter(
        (ln) =>
          ln.trim().startsWith("- ") &&
          !ln.includes("**Q&A Script") &&
          !ln.includes("Forbidden on slides"),
      )
      .map((ln) => ln.replace(/^\s*-\s*/, "").trim());
    backups.push({ id, title, bodyLines, scriptText });
  }

  return { pages, backups };
}

export interface VerifySpecOptions {
  readonly maxSlideWords?: number | undefined;
  readonly maxWpm?: number | undefined;
  readonly maxTalkSec?: number | undefined;
  readonly truthPaths?: readonly string[] | undefined;
  readonly allowNumbers?: readonly string[] | undefined;
  readonly forbidPatterns?: readonly string[] | undefined;
}

export interface VerifySpecResult {
  readonly ok: boolean;
  readonly mainPages: number;
  readonly backupPages: number;
  readonly maxOnSlideWords: number;
  readonly diagnostics: readonly SpecDiagnostic[];
  readonly spec: ParsedSpec;
}

export async function verifySpecFile(
  specPath: string,
  options: VerifySpecOptions = {},
): Promise<VerifySpecResult> {
  const maxSlideWords = options.maxSlideWords ?? 60;
  const maxWpm = options.maxWpm ?? 115;
  const maxTalkSec = options.maxTalkSec ?? 0;
  const truthPaths = options.truthPaths ?? [];
  const allowNumbers = options.allowNumbers ?? [];
  const forbidPatterns = options.forbidPatterns ?? [];

  const mdText = await readFile(specPath, "utf8");
  const spec = parseSlideSpec(mdText);
  const diags: SpecDiagnostic[] = [];

  if (spec.pages.length === 0) {
    return {
      ok: false,
      mainPages: 0,
      backupPages: spec.backups.length,
      maxOnSlideWords: 0,
      diagnostics: [
        {
          code: "no-pages-found",
          page: "Global",
          message: "No '## Page N · Title' sections found",
          fix: "Format main slides with '## Page N · Title'",
        },
      ],
      spec,
    };
  }

  const nums = spec.pages.map((p) => p.number);
  const first = nums[0] ?? 0;
  const expected = nums.map((_, idx) => first + idx);
  if (nums.some((n, idx) => n !== expected[idx])) {
    diags.push({
      code: "non-contiguous-pages",
      page: "Global",
      message: `Page numbers [${nums.join(", ")}] != [${expected.join(", ")}]`,
      fix: "Renumber ## Page headings sequentially",
    });
  }

  const totalsByMode = new Map<string, number>();
  for (const p of spec.pages) {
    const pid = `Page ${p.number}`;
    if (p.goal.length === 0) {
      diags.push({
        code: "missing-goal",
        page: pid,
        message: "Missing **Communication Goal:**",
        fix: `Add '**Communication Goal:** <takeaway>' to ${pid}`,
      });
    }
    if (p.slot !== undefined && !VALID_SLOTS.has(p.slot)) {
      diags.push({
        code: "invalid-slot",
        page: pid,
        message: `Unknown Layout Slot '${p.slot}'`,
        fix: `Use one of: ${[...VALID_SLOTS].sort().join(", ")}`,
      });
    }
    if (p.onSlideWords > maxSlideWords) {
      diags.push({
        code: "slide-word-overflow",
        page: pid,
        message: `Visible words ${p.onSlideWords} > ${maxSlideWords}`,
        fix: "Cut prose or move detail into Speaker Script / Backup",
      });
    }
    if (p.zeroNumbers && /(?<![\d.])\d+\.\d{2,4}(?![\d])/.test(p.onSlideText)) {
      diags.push({
        code: "restraint-spoiler",
        page: pid,
        message: "ZERO-number page contains decimal metrics",
        fix: "Remove spoiler result decimals from framing/RQ slide",
      });
    }
    if (p.scripts.length === 0) {
      diags.push({
        code: "missing-script",
        page: pid,
        message: "Missing timed Speaker Script block",
        fix: `Add '**Speaker Script (m:ss · N words):**' blockquote to ${pid}`,
      });
    }
    for (const sc of p.scripts) {
      totalsByMode.set(sc.mode, (totalsByMode.get(sc.mode) ?? 0) + sc.seconds);
      if (sc.seconds >= 15 && sc.wpm > maxWpm) {
        diags.push({
          code: "wpm-overflow",
          page: pid,
          message: `${sc.mode} ${sc.wpm.toFixed(1)} WPM (${sc.words}w/${sc.seconds}s) > ${maxWpm.toFixed(1)}`,
          fix: "Trim spoken words or raise slide time budget",
        });
      }
    }
  }

  if (maxTalkSec > 0) {
    for (const [mode, totalSec] of totalsByMode.entries()) {
      if (totalSec > maxTalkSec) {
        diags.push({
          code: "talk-time-overflow",
          page: "Global",
          message: `${mode} total ${totalSec}s > ${maxTalkSec}s`,
          fix: "Move secondary slides to ### Backup B1..Bn",
        });
      }
    }
  }

  if (truthPaths.length > 0) {
    const known = new Set<string>(["0.0000", ...allowNumbers]);
    for (const tp of truthPaths) {
      const payload = JSON.parse(await readFile(tp, "utf8")) as JsonValue;
      collectTruthNumbers(payload, known);
    }
    const scrubbed = mdText
      .split("\n")
      .filter((ln) => !ln.includes("Forbidden on slides"))
      .join("\n");
    const unknownSet = new Set<string>();
    for (const m of scrubbed.matchAll(/(?<![\d.])\d\.\d{3,4}(?![\d])/g)) {
      if (!known.has(m[0])) unknownSet.add(m[0]);
    }
    if (unknownSet.size > 0) {
      const unknown = [...unknownSet].sort().slice(0, 10);
      diags.push({
        code: "unknown-decimal",
        page: "Global",
        message: `Decimals absent from truth JSON: ${unknown.join(", ")}`,
        fix: "Sync numbers from truth JSON or pass --allow-numbers",
      });
    }
  }

  const cleanBody = mdText
    .split("\n")
    .filter((ln) => !ln.includes("Forbidden") && !ln.includes("**Restraint:**"))
    .join("\n");
  for (const pat of forbidPatterns) {
    if (new RegExp(pat, "i").test(cleanBody)) {
      diags.push({
        code: "forbidden-token",
        page: "Global",
        message: `Matched forbidden pattern: ${pat}`,
        fix: `Purge '${pat}' from slides and scripts`,
      });
    }
  }

  const maxOnSlideWords = spec.pages.reduce((acc, p) => Math.max(acc, p.onSlideWords), 0);
  return {
    ok: diags.length === 0,
    mainPages: spec.pages.length,
    backupPages: spec.backups.length,
    maxOnSlideWords,
    diagnostics: diags,
    spec,
  };
}
