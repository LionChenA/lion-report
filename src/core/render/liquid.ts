import { Liquid } from "liquidjs";
import type { Template } from "liquidjs";
import { LionReportError } from "../errors.ts";

/**Forbidden Liquid tags overridden with parse-time hard errors (`D-05` / `R-02`). */
export const FORBIDDEN_LIQUID_TAGS = ["include", "render", "layout", "block", "raw"] as const;

/**
 * Exact 22 pure deterministic filters permitted inside `template.liquid` and `layout.liquid`.
 * All built-in `liquidjs` filters (including `| raw`, which would otherwise bypass `outputEscape: "escape"`)
 * are unregistered before installing this allowlist.
 */
export const ALLOWED_LIQUID_FILTERS = [
  "default",
  "downcase",
  "upcase",
  "capitalize",
  "strip",
  "truncate",
  "append",
  "prepend",
  "replace",
  "split",
  "join",
  "size",
  "plus",
  "minus",
  "times",
  "divided_by",
  "modulo",
  "round",
  "first",
  "last",
  "date",
  "slugify",
] as const;

const TRUSTED_SLOT_SCOPE_KEY = "__lr_trusted_slot_html__";
const TRUSTED_REGIONS_SCOPE_KEY = "__lr_trusted_regions__";

function formatUtcDate(input: unknown, pattern = "%Y-%m-%d"): string {
  const raw = typeof input === "string" || typeof input === "number" ? input : String(input ?? "");
  const trimmed = String(raw).trim();
  if (trimmed.length === 0) return "";
  const isoCandidate = /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? `${trimmed}T00:00:00Z` : trimmed;
  const parsed = new Date(isoCandidate);
  if (Number.isNaN(parsed.getTime())) {
    return trimmed;
  }

  const yyyy = String(parsed.getUTCFullYear()).padStart(4, "0");
  const mm = String(parsed.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(parsed.getUTCDate()).padStart(2, "0");
  const hh = String(parsed.getUTCHours()).padStart(2, "0");
  const min = String(parsed.getUTCMinutes()).padStart(2, "0");
  const ss = String(parsed.getUTCSeconds()).padStart(2, "0");

  return pattern
    .replaceAll("%Y", yyyy)
    .replaceAll("%m", mm)
    .replaceAll("%d", dd)
    .replaceAll("%H", hh)
    .replaceAll("%M", min)
    .replaceAll("%S", ss);
}

function slugifyDeterministic(input: unknown): string {
  return String(input ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
}

function toFiniteNumber(val: unknown): number {
  const num = Number(val);
  return Number.isFinite(num) ? num : 0;
}

/**
 * Creates a locked 4-point sandboxed `Liquid` engine (`D-05` Verdict 1 & `R-02` Check 1):
 * 1. `strictVariables: true`
 * 2. `strictFilters: true`
 * 3. `ownPropertyOnly: true`
 * 4. `outputEscape: "escape"` (with built-in `| raw` filter stripped!)
 */
export function createLockedLiquidEngine(): Liquid {
  const engine = new Liquid({
    strictVariables: true,
    strictFilters: true,
    ownPropertyOnly: true,
    outputEscape: "escape",
    timezoneOffset: 0,
    relativeReference: false,
    dynamicPartials: false,
  });

  // Strip every default LiquidJS filter (especially `raw`) before installing our deterministic allowlist.
  for (const existingFilter of Object.keys(engine.filters)) {
    engine.unregisterFilter(existingFilter);
  }

  engine.registerFilter("default", (v: unknown, fallback: unknown = "") =>
    v === undefined || v === null || v === false || v === "" ? fallback : v,
  );
  engine.registerFilter("downcase", (v: unknown) => String(v ?? "").toLowerCase());
  engine.registerFilter("upcase", (v: unknown) => String(v ?? "").toUpperCase());
  engine.registerFilter("capitalize", (v: unknown) => {
    const s = String(v ?? "");
    return s.length === 0 ? "" : s.slice(0, 1).toUpperCase() + s.slice(1);
  });
  engine.registerFilter("strip", (v: unknown) => String(v ?? "").trim());
  engine.registerFilter("truncate", (v: unknown, len: unknown = 50, suffix: unknown = "...") => {
    const s = String(v ?? "");
    const max = Math.max(0, Math.trunc(toFiniteNumber(len)));
    const tail = String(suffix);
    if (s.length <= max) return s;
    return s.slice(0, Math.max(0, max - tail.length)) + tail;
  });
  engine.registerFilter(
    "append",
    (v: unknown, suffix: unknown = "") => `${String(v ?? "")}${String(suffix)}`,
  );
  engine.registerFilter(
    "prepend",
    (v: unknown, prefix: unknown = "") => `${String(prefix)}${String(v ?? "")}`,
  );
  engine.registerFilter("replace", (v: unknown, search: unknown = "", replacement: unknown = "") =>
    String(v ?? "").replaceAll(String(search), String(replacement)),
  );
  engine.registerFilter("split", (v: unknown, sep: unknown = ",") =>
    String(v ?? "").split(String(sep)),
  );
  engine.registerFilter("join", (v: unknown, sep: unknown = ", ") =>
    Array.isArray(v) ? v.map((item) => String(item ?? "")).join(String(sep)) : String(v ?? ""),
  );
  engine.registerFilter("size", (v: unknown) => {
    if (typeof v === "string" || Array.isArray(v)) return v.length;
    if (v !== null && typeof v === "object") return Object.keys(v).length;
    return 0;
  });
  engine.registerFilter("plus", (a: unknown, b: unknown) => toFiniteNumber(a) + toFiniteNumber(b));
  engine.registerFilter("minus", (a: unknown, b: unknown) => toFiniteNumber(a) - toFiniteNumber(b));
  engine.registerFilter("times", (a: unknown, b: unknown) => toFiniteNumber(a) * toFiniteNumber(b));
  engine.registerFilter("divided_by", (a: unknown, b: unknown) => {
    const denom = toFiniteNumber(b);
    return denom === 0 ? 0 : toFiniteNumber(a) / denom;
  });
  engine.registerFilter("modulo", (a: unknown, b: unknown) => {
    const denom = toFiniteNumber(b);
    return denom === 0 ? 0 : toFiniteNumber(a) % denom;
  });
  engine.registerFilter("round", (v: unknown, precision: unknown = 0) => {
    const digits = Math.max(0, Math.min(10, Math.trunc(toFiniteNumber(precision))));
    const factor = 10 ** digits;
    return Math.round(toFiniteNumber(v) * factor) / factor;
  });
  engine.registerFilter("first", (v: unknown) => (Array.isArray(v) ? (v[0] ?? null) : null));
  engine.registerFilter("last", (v: unknown) =>
    Array.isArray(v) && v.length > 0 ? (v[v.length - 1] ?? null) : null,
  );
  engine.registerFilter("date", (v: unknown, fmt?: unknown) =>
    formatUtcDate(v, typeof fmt === "string" && fmt.length > 0 ? fmt : "%Y-%m-%d"),
  );
  engine.registerFilter("slugify", (v: unknown) => slugifyDeterministic(v));

  for (const forbidden of FORBIDDEN_LIQUID_TAGS) {
    engine.registerTag(forbidden, {
      parse(): void {
        throw new LionReportError({
          code: "unsafe-liquid-template",
          exitCode: 1,
          message: `Forbidden Liquid tag "{% ${forbidden} %}" in asset template.`,
          hint: `Remove "{% ${forbidden} %}". Shareable Liquid templates cannot read files or disable HTML escaping.`,
        });
      },
      render(): string {
        return "";
      },
    });
  }

  engine.registerTag("slot", {
    parse(token): void {
      if (token.args.trim().length > 0) {
        throw new LionReportError({
          code: "unsafe-liquid-template",
          exitCode: 1,
          message: `"{% slot %}" takes no arguments (received "${token.args.trim()}").`,
        });
      }
    },
    render(ctx, emitter): void {
      const env = ctx.environments as Record<string, unknown>;
      const trustedHtml = env[TRUSTED_SLOT_SCOPE_KEY];
      if (typeof trustedHtml === "string") {
        emitter.write(trustedHtml);
      }
    },
  });

  engine.registerTag("region", {
    parse(token): void {
      const regionName = token.args.trim().replace(/^['"]|['"]$/g, "");
      if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(regionName)) {
        throw new LionReportError({
          code: "unsafe-liquid-template",
          exitCode: 1,
          message: `Invalid "{% region %}" identifier "${token.args.trim()}".`,
          hint: "Pass a valid region name such as {% region header %}, {% region toc %}, {% region content %}, or {% region footer %}.",
        });
      }
      this["regionName"] = regionName;
    },
    render(ctx, emitter): void {
      const regionName = String(this["regionName"] ?? "");
      const env = ctx.environments as Record<string, unknown>;
      const regions = env[TRUSTED_REGIONS_SCOPE_KEY];
      if (regions !== null && typeof regions === "object") {
        const val = (regions as Record<string, unknown>)[regionName];
        if (typeof val === "string") {
          emitter.write(val);
          return;
        }
      }
      throw new LionReportError({
        code: "unsafe-liquid-template",
        exitCode: 1,
        message: `Unknown layout region "${regionName}" in {% region ${regionName} %}.`,
      });
    },
  });

  return engine;
}

function wrapLiquidFailure(err: unknown, file?: string): never {
  if (err instanceof LionReportError) {
    throw err;
  }
  const msg = err instanceof Error ? err.message : String(err);
  throw new LionReportError({
    code: "unsafe-liquid-template",
    exitCode: 1,
    message: `Liquid template violation${file !== undefined ? ` in ${file}` : ""}: ${msg}`,
    hint: "Ensure all variables are declared in schema.json, only allowlisted filters are used, and forbidden tags are absent.",
    diagnostics: [
      {
        severity: "error",
        code: "unsafe-liquid-template",
        message: msg,
        file,
      },
    ],
  });
}

/** Static parse check used during `check` and `add` staging review without executing a render. */
export function parseLiquidTemplate(engine: Liquid, source: string, filepath?: string): Template[] {
  try {
    return engine.parse(source, filepath);
  } catch (err) {
    wrapLiquidFailure(err, filepath);
  }
}

/**
 * Seeds omitted optional keys declared in `schema.json` `properties` (and array `items.properties`)
 * to `null` so `{% if optionalProp %}` evaluates cleanly under `strictVariables: true` while typos
 * (`{{ undeclaredTypo }}`) still throw `unsafe-liquid-template`.
 */
export function normalizePropsForLiquid(
  validatedProps: Readonly<Record<string, unknown>>,
  jsonSchema: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...validatedProps };
  const properties = jsonSchema["properties"];
  if (properties === null || typeof properties !== "object") {
    return result;
  }

  const propEntries = Object.entries(properties as Record<string, unknown>);
  for (const [key, propDef] of propEntries) {
    if (!(key in result) || result[key] === undefined) {
      result[key] = null;
      continue;
    }

    const currentVal = result[key];
    if (
      Array.isArray(currentVal) &&
      propDef !== null &&
      typeof propDef === "object" &&
      (propDef as Record<string, unknown>)["items"] !== null &&
      typeof (propDef as Record<string, unknown>)["items"] === "object"
    ) {
      const itemSchema = (propDef as Record<string, unknown>)["items"] as Record<string, unknown>;
      result[key] = currentVal.map((elem) =>
        elem !== null && typeof elem === "object" && !Array.isArray(elem)
          ? normalizePropsForLiquid(elem as Record<string, unknown>, itemSchema)
          : elem,
      );
    } else if (
      currentVal !== null &&
      typeof currentVal === "object" &&
      !Array.isArray(currentVal) &&
      propDef !== null &&
      typeof propDef === "object"
    ) {
      result[key] = normalizePropsForLiquid(
        currentVal as Record<string, unknown>,
        propDef as Record<string, unknown>,
      );
    }
  }

  return result;
}

export function renderComponentLiquidSync(options: {
  readonly engine: Liquid;
  readonly templateSource: string;
  readonly filepath?: string | undefined;
  readonly normalizedProps: Readonly<Record<string, unknown>>;
  readonly trustedSlotHtml?: string | undefined;
  readonly i18n?: Readonly<Record<string, string>> | undefined;
}): string {
  if (options.templateSource.includes(TRUSTED_SLOT_SCOPE_KEY)) {
    throw new LionReportError({
      code: "unsafe-liquid-template",
      exitCode: 1,
      message: `Template${options.filepath !== undefined ? ` ${options.filepath}` : ""} cannot reference internal slot key directly.`,
    });
  }

  try {
    const parsed = options.engine.parse(options.templateSource, options.filepath);
    const scope: Record<string, unknown> = {
      ...options.normalizedProps,
      t: options.i18n ?? {},
      [TRUSTED_SLOT_SCOPE_KEY]: options.trustedSlotHtml ?? "",
    };
    return String(options.engine.renderSync(parsed, scope));
  } catch (err) {
    wrapLiquidFailure(err, options.filepath);
  }
}

export function renderTemplateLayoutLiquidSync(options: {
  readonly engine: Liquid;
  readonly layoutSource: string;
  readonly filepath?: string | undefined;
  readonly contextVars: Readonly<Record<string, unknown>>;
  readonly trustedRegions: Readonly<Record<string, string>>;
  readonly i18n?: Readonly<Record<string, string>> | undefined;
}): string {
  if (options.layoutSource.includes(TRUSTED_REGIONS_SCOPE_KEY)) {
    throw new LionReportError({
      code: "unsafe-liquid-template",
      exitCode: 1,
      message: `Layout${options.filepath !== undefined ? ` ${options.filepath}` : ""} cannot reference internal regions key directly.`,
    });
  }

  try {
    const parsed = options.engine.parse(options.layoutSource, options.filepath);
    const scope: Record<string, unknown> = {
      ...options.contextVars,
      t: options.i18n ?? {},
      [TRUSTED_REGIONS_SCOPE_KEY]: options.trustedRegions,
    };
    return String(options.engine.renderSync(parsed, scope));
  } catch (err) {
    wrapLiquidFailure(err, options.filepath);
  }
}
