import { createHash } from "node:crypto";
import { parse } from "parse5";
import type { DefaultTreeAdapterTypes } from "parse5";
import { L1_BEHAVIOR_BUNDLES } from "../behaviors/generated-bundles.ts";
import type { L1BehaviorName } from "../behaviors/generated-bundles.ts";
import { LionReportError } from "../errors.ts";

export const CANONICAL_L1_BEHAVIOR_ORDER: readonly L1BehaviorName[] = [
  "theme-toggle",
  "lang-toggle",
  "copy-code",
  "tabs",
  "sort-table",
] as const;

const KNOWN_BEHAVIORS = new Set<string>(CANONICAL_L1_BEHAVIOR_ORDER);

export function isKnownL1Behavior(name: string): name is L1BehaviorName {
  return KNOWN_BEHAVIORS.has(name);
}

export function computeCspScriptSha256(scriptBody: string): string {
  const digest = createHash("sha256").update(scriptBody, "utf8").digest("base64");
  return `'sha256-${digest}'`;
}

function walkElements(
  node: DefaultTreeAdapterTypes.Node,
  visit: (el: DefaultTreeAdapterTypes.Element) => void,
): void {
  if ("tagName" in node && "attrs" in node) {
    visit(node);
  }
  if ("childNodes" in node && Array.isArray(node.childNodes)) {
    for (const child of node.childNodes) {
      walkElements(child, visit);
    }
  }
}

/** Collects all distinct `data-lr-behavior="<name>"` values present in an HTML string via `parse5`. */
export function collectEmittedBehaviorsFromHtml(html: string): readonly string[] {
  const doc = parse(html);
  const found = new Set<string>();

  walkElements(doc, (el) => {
    for (const attr of el.attrs) {
      if (attr.name === "data-lr-behavior") {
        const names = attr.value
          .split(/\s+/)
          .map((item) => item.trim())
          .filter((item) => item.length > 0);
        for (const name of names) {
          found.add(name);
        }
      }
    }
  });

  return [...found];
}

export interface ResolvedBehaviorScripts {
  readonly activeBehaviors: readonly L1BehaviorName[];
  readonly scriptTagsHtml: string;
  readonly cspScriptHashes: readonly string[];
}

/**
 * Validates the one-way subset rule (`emittedHtmlBehaviors ⊆ declaredBehaviors`) and returns
 * deduplicated inline `<script data-lr-behavior-script="<name>">` tags plus exact CSP `'sha256-...'`
 * tokens for ONLY the behaviors actually emitted in `bodyHtml`.
 *
 * - Unused declared behaviors (e.g. `<Compare sortable={false}>` declaring `behaviors: ["sort-table"]`)
 *   pass cleanly and emit **0** scripts.
 * - Unknown behavior names fail with `unknown-behavior` (`exitCode: 1`).
 * - Known L1 behaviors emitted without declaration fail with `undeclared-behavior` (`exitCode: 1`).
 */
export function resolveAndBundleActiveBehaviors(options: {
  readonly bodyHtml: string;
  readonly declaredBehaviors: ReadonlySet<string>;
}): ResolvedBehaviorScripts {
  const emitted = collectEmittedBehaviorsFromHtml(options.bodyHtml);

  for (const name of emitted) {
    if (!isKnownL1Behavior(name)) {
      throw new LionReportError({
        code: "unknown-behavior",
        exitCode: 1,
        message: `HTML emitted unknown data-lr-behavior="${name}". Only the 5 built-in L1 behaviors (${CANONICAL_L1_BEHAVIOR_ORDER.join(", ")}) are permitted in 0.1.`,
        hint: "Remove the custom behavior attribute; L2 custom runtime scripts are not enabled in 0.1.",
      });
    }

    if (!options.declaredBehaviors.has(name)) {
      throw new LionReportError({
        code: "undeclared-behavior",
        exitCode: 1,
        message: `HTML emitted data-lr-behavior="${name}", which is not declared in any active asset's manifest.json behaviors[].`,
        hint: `Add "${name}" to the template or component manifest.json "behaviors" array.`,
      });
    }
  }

  const emittedSet = new Set(emitted);
  const activeBehaviors = CANONICAL_L1_BEHAVIOR_ORDER.filter((name) => emittedSet.has(name));

  if (activeBehaviors.length === 0) {
    return {
      activeBehaviors: [],
      scriptTagsHtml: "",
      cspScriptHashes: [],
    };
  }

  const scriptTags: string[] = [];
  const cspHashes: string[] = [];

  for (const name of activeBehaviors) {
    const code = L1_BEHAVIOR_BUNDLES[name];
    cspHashes.push(computeCspScriptSha256(code));
    scriptTags.push(`<script data-lr-behavior-script="${name}">${code}</script>`);
  }

  return {
    activeBehaviors,
    scriptTagsHtml: scriptTags.join("\n"),
    cspScriptHashes: cspHashes,
  };
}
