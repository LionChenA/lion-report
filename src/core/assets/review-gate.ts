import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { compilePrimitiveValidator } from "../catalog/validator.ts";
import { LionReportError } from "../errors.ts";
import {
  CANONICAL_L1_BEHAVIOR_ORDER,
  collectEmittedBehaviorsFromHtml,
  isKnownL1Behavior,
} from "../render/behaviors.ts";
import {
  deriveComponentHostTag,
  scopeComponentStylesheet,
  verifyStylesheetSecurity,
} from "../render/css-scope.ts";
import { createLockedLiquidEngine, parseLiquidTemplate } from "../render/liquid.ts";
import { compileDesignMdTokens } from "../tokens/index.ts";
import type { AssetManifest, Diagnostic } from "../types.ts";
import { verifyAssetDirectoryAllowlist } from "./allowlist.ts";
import { parseAssetManifest } from "./manifest.ts";
import { verifyEngineCompatibility } from "./semver.ts";

export interface StagedAssetReviewResult {
  readonly manifest: AssetManifest;
  readonly files: readonly string[];
  readonly warnings: readonly Diagnostic[];
}

const STATIC_SCRIPT_TAG_RE = /<\s*script\b/i;
const STATIC_INLINE_EVENT_RE = /\s+on[a-z]+\s*=/i;

/**
 * Strips Liquid `{% ... %}` and `{{ ... }}` blocks before scanning static HTML attributes in
 * `.liquid` templates so static security checks catch raw `<script>`, `on*=` handlers, and
 * undeclared/unknown `data-lr-behavior="..."` attributes at `lion-report add` time.
 */
function reviewStaticLiquidHtml(options: {
  readonly liquidSource: string;
  readonly declaredBehaviors: readonly string[] | undefined;
  readonly filePath: string;
}): void {
  const withoutLiquid = options.liquidSource
    .replace(/\{%[\s\S]*?%\}/g, " ")
    .replace(/\{\{[\s\S]*?\}\}/g, " ");

  if (STATIC_SCRIPT_TAG_RE.test(withoutLiquid)) {
    throw new LionReportError({
      code: "unsafe-liquid-template",
      exitCode: 1,
      message: `Forbidden <script> tag inside ${options.filePath}.`,
      hint: "Remove <script> tags; shareable assets may only declare built-in L1 behaviors via data-lr-behavior.",
    });
  }

  if (STATIC_INLINE_EVENT_RE.test(withoutLiquid)) {
    throw new LionReportError({
      code: "unsafe-liquid-template",
      exitCode: 1,
      message: `Forbidden inline event handler attribute (on*) inside ${options.filePath}.`,
      hint: "Remove inline on* event handlers; use declarative L1 data-lr-behavior attributes instead.",
    });
  }

  const declaredSet = new Set(options.declaredBehaviors ?? []);
  const emitted = collectEmittedBehaviorsFromHtml(withoutLiquid);
  for (const name of emitted) {
    if (!isKnownL1Behavior(name)) {
      throw new LionReportError({
        code: "unknown-behavior",
        exitCode: 1,
        message: `Unknown data-lr-behavior="${name}" in ${options.filePath}. Allowed L1 behaviors: ${CANONICAL_L1_BEHAVIOR_ORDER.join(", ")}.`,
        hint: "Use only the 5 built-in L1 behaviors in 0.1.",
      });
    }
    if (!declaredSet.has(name)) {
      throw new LionReportError({
        code: "undeclared-behavior",
        exitCode: 1,
        message: `Template ${options.filePath} emits data-lr-behavior="${name}" without declaring "${name}" in manifest.json behaviors[].`,
        hint: `Add "${name}" to manifest.json "behaviors".`,
      });
    }
  }
}

/**
 * Runs the complete `D-05` Verdict 5 static security review over a single staged asset directory
 * in `os.tmpdir()` BEFORE any files are written to the user's `.lion-report/` workspace:
 * 1. `manifest.json` `.strict()` schema (`0.1`) + `engines` SemVer check
 * 2. Fixed-filename allowlist (`disallowed-asset-file`, exit `1`)
 * 3. Kind-specific deep checks:
 *    - `theme`: `DESIGN.md` token compiler + optional `theme.css` Lightning CSS guard
 *    - `component`: `schema.json` Ajv Draft 2020-12 compile + `template.liquid` 4-point locked
 *      LiquidJS parse + static `<script>`/`on*`/`data-lr-behavior` scan + optional `style.css`
 *      Lightning CSS `<lr-*>` recursive selector guard
 *    - `template`: `layout.liquid` 4-point locked LiquidJS parse + static `<script>`/`on*`/
 *      `data-lr-behavior` scan + `style.css` and optional `print.css` Lightning CSS guard
 */
export async function reviewStagedAssetDirectory(options: {
  readonly dirPath: string;
  readonly ignoreEngines?: boolean | undefined;
}): Promise<StagedAssetReviewResult> {
  const manifestPath = join(options.dirPath, "manifest.json");
  if (!existsSync(manifestPath)) {
    throw new LionReportError({
      code: "asset-manifest-invalid",
      exitCode: 1,
      message: `Staged asset directory is missing required manifest.json (${options.dirPath}).`,
    });
  }

  const manifestText = await readFile(manifestPath, "utf8");
  const manifest = parseAssetManifest(manifestText, manifestPath);
  const files = verifyAssetDirectoryAllowlist(options.dirPath, manifest.kind);
  const warnings = verifyEngineCompatibility({
    label: `Asset ${manifest.id}`,
    engines: manifest.engines,
    file: manifestPath,
    ignoreEngines: options.ignoreEngines,
  });

  if (manifest.kind === "theme") {
    const designMdPath = join(options.dirPath, "DESIGN.md");
    const designMd = await readFile(designMdPath, "utf8");
    compileDesignMdTokens(designMd, designMdPath);

    const themeCssPath = join(options.dirPath, "theme.css");
    if (existsSync(themeCssPath)) {
      verifyStylesheetSecurity(await readFile(themeCssPath, "utf8"), themeCssPath);
    }
    return { manifest, files, warnings };
  }

  const liquidEngine = createLockedLiquidEngine();

  if (manifest.kind === "component") {
    const schemaPath = join(options.dirPath, "schema.json");
    let rawSchema: unknown;
    try {
      rawSchema = JSON.parse(await readFile(schemaPath, "utf8"));
    } catch (err) {
      throw new LionReportError({
        code: "asset-manifest-invalid",
        exitCode: 1,
        message: `Malformed component schema.json at ${schemaPath}: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
    if (rawSchema === null || typeof rawSchema !== "object" || Array.isArray(rawSchema)) {
      throw new LionReportError({
        code: "asset-manifest-invalid",
        exitCode: 1,
        message: `Component schema.json at ${schemaPath} must be a JSON Schema object.`,
      });
    }
    compilePrimitiveValidator(
      rawSchema as Record<string, unknown>,
      manifest.id,
      "asset-manifest-invalid",
      1,
    );

    const templatePath = join(options.dirPath, "template.liquid");
    const templateSource = await readFile(templatePath, "utf8");
    parseLiquidTemplate(liquidEngine, templateSource, templatePath);
    reviewStaticLiquidHtml({
      liquidSource: templateSource,
      declaredBehaviors: manifest.behaviors,
      filePath: templatePath,
    });

    const stylePath = join(options.dirPath, "style.css");
    if (existsSync(stylePath)) {
      const hostTag = deriveComponentHostTag(manifest.id);
      scopeComponentStylesheet({
        css: await readFile(stylePath, "utf8"),
        hostTag,
        componentKind: manifest.componentKind,
        file: stylePath,
      });
    }

    return { manifest, files, warnings };
  }

  // Template asset
  const layoutPath = join(options.dirPath, "layout.liquid");
  const layoutSource = await readFile(layoutPath, "utf8");
  parseLiquidTemplate(liquidEngine, layoutSource, layoutPath);
  reviewStaticLiquidHtml({
    liquidSource: layoutSource,
    declaredBehaviors: manifest.behaviors,
    filePath: layoutPath,
  });

  const stylePath = join(options.dirPath, "style.css");
  verifyStylesheetSecurity(await readFile(stylePath, "utf8"), stylePath);

  const printPath = join(options.dirPath, "print.css");
  if (existsSync(printPath)) {
    verifyStylesheetSecurity(await readFile(printPath, "utf8"), printPath);
  }

  return { manifest, files, warnings };
}
