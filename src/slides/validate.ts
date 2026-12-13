import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import { promisify } from "node:util";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import JSZip from "jszip";

const execFileAsync = promisify(execFile);

export interface ValidationDiagnostic {
  readonly code: string;
  readonly part: string;
  readonly message: string;
}

export interface ValidatePptxResult {
  readonly ok: boolean;
  readonly checkedXmlFiles: number;
  readonly xsdChecked: boolean;
  readonly diagnostics: readonly ValidationDiagnostic[];
}

function resolveRelTarget(basePart: string, target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  return posix.normalize(posix.join(posix.dirname(basePart), target));
}

function asRecordArray(val: unknown): readonly Record<string, unknown>[] {
  if (val === undefined || val === null) return [];
  if (Array.isArray(val)) return val as readonly Record<string, unknown>[];
  return [val as Record<string, unknown>];
}

export async function validatePptxPackage(
  pptxPath: string,
  options: { readonly schemasDir?: string | undefined } = {},
): Promise<ValidatePptxResult> {
  if (!existsSync(pptxPath)) {
    return {
      ok: false,
      checkedXmlFiles: 0,
      xsdChecked: false,
      diagnostics: [
        { code: "missing-file", part: pptxPath, message: `File not found: ${pptxPath}` },
      ],
    };
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(await readFile(pptxPath));
  } catch (err) {
    return {
      ok: false,
      checkedXmlFiles: 0,
      xsdChecked: false,
      diagnostics: [
        {
          code: "invalid-zip",
          part: pptxPath,
          message: err instanceof Error ? err.message : String(err),
        },
      ],
    };
  }

  const diags: ValidationDiagnostic[] = [];
  const allNames = new Set(Object.keys(zip.files).filter((n) => !zip.files[n]?.dir));

  for (const required of ["[Content_Types].xml", "_rels/.rels", "ppt/presentation.xml"]) {
    if (!allNames.has(required)) {
      diags.push({
        code: "missing-core-part",
        part: required,
        message: `Missing required OOXML part: ${required}`,
      });
    }
  }

  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    removeNSPrefix: true,
    isArray: (name) =>
      name === "Relationship" || name === "Override" || name === "Default" || name === "sldId",
  });

  let xmlCount = 0;
  const parsedXml = new Map<string, Record<string, unknown>>();
  for (const name of allNames) {
    if (!name.endsWith(".xml") && !name.endsWith(".rels")) continue;
    const raw = await zip.files[name]?.async("string");
    if (raw === undefined) continue;
    xmlCount += 1;
    const valid = XMLValidator.validate(raw);
    if (valid !== true) {
      diags.push({
        code: "malformed-xml",
        part: name,
        message: `${valid.err.code}: ${valid.err.msg} (line ${valid.err.line})`,
      });
      continue;
    }
    parsedXml.set(name, parser.parse(raw) as Record<string, unknown>);
  }

  for (const [name, doc] of parsedXml.entries()) {
    if (!name.endsWith(".rels")) continue;
    const rels = doc["Relationships"] as Record<string, unknown> | undefined;
    const items = asRecordArray(rels?.["Relationship"]);
    const ownerPart =
      name === "_rels/.rels"
        ? ""
        : name.replace(/\/_rels\/([^/]+)\.rels$/, "/$1").replace(/^_rels\/([^/]+)\.rels$/, "$1");
    for (const rel of items) {
      const mode = String(rel["@_TargetMode"] ?? "");
      const target = String(rel["@_Target"] ?? "");
      if (mode === "External" || target.length === 0) continue;
      const resolved =
        ownerPart.length === 0 ? target.replace(/^\/+/, "") : resolveRelTarget(ownerPart, target);
      if (!allNames.has(resolved)) {
        diags.push({
          code: "broken-relationship",
          part: name,
          message: `Broken relationship target '${target}' -> '${resolved}'`,
        });
      }
    }
  }

  const ctDoc = parsedXml.get("[Content_Types].xml");
  const typesObj = ctDoc?.["Types"] as Record<string, unknown> | undefined;
  const overrides = new Set<string>(
    asRecordArray(typesObj?.["Override"]).map((o) =>
      String(o["@_PartName"] ?? "").replace(/^\/+/, ""),
    ),
  );
  const defaults = new Set<string>(
    asRecordArray(typesObj?.["Default"]).map((d) => String(d["@_Extension"] ?? "").toLowerCase()),
  );
  for (const name of allNames) {
    if (name === "[Content_Types].xml" || name.endsWith(".rels")) continue;
    const ext = name.includes(".") ? (name.split(".").pop() ?? "").toLowerCase() : "";
    if (!overrides.has(name) && !defaults.has(ext)) {
      diags.push({
        code: "missing-content-type",
        part: name,
        message: `Part '${name}' lacks an Override or Default extension entry in [Content_Types].xml`,
      });
    }
  }

  const presDoc = parsedXml.get("ppt/presentation.xml");
  const pres = presDoc?.["presentation"] as Record<string, unknown> | undefined;
  const sldIdLst = pres?.["sldIdLst"] as Record<string, unknown> | undefined;
  const sldIds = asRecordArray(sldIdLst?.["sldId"]);
  const seenSldIds = new Set<string>();
  for (const sid of sldIds) {
    const idVal = String(sid["@_id"] ?? "");
    if (idVal.length === 0 || seenSldIds.has(idVal)) {
      diags.push({
        code: "duplicate-slide-id",
        part: "ppt/presentation.xml",
        message: `Invalid or duplicate <p:sldId id="${idVal}"/>`,
      });
    }
    seenSldIds.add(idVal);
  }

  let xsdChecked = false;
  if (
    options.schemasDir !== undefined &&
    existsSync(join(options.schemasDir, "ISO-IEC29500-4_2016/pml.xsd")) &&
    existsSync("/usr/bin/xmllint")
  ) {
    const work = await mkdtemp(join(tmpdir(), "lion-slides-xsd-"));
    try {
      const presXml = await zip.files["ppt/presentation.xml"]?.async("nodebuffer");
      if (presXml) {
        const tmpXml = join(work, "presentation.xml");
        await mkdir(dirname(tmpXml), { recursive: true });
        await writeFile(tmpXml, presXml);
        xsdChecked = true;
        try {
          await execFileAsync("/usr/bin/xmllint", [
            "--noout",
            "--schema",
            join(options.schemasDir, "ISO-IEC29500-4_2016/pml.xsd"),
            tmpXml,
          ]);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          diags.push({ code: "xsd-validation-failed", part: "ppt/presentation.xml", message: msg });
        }
      }
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  }

  return {
    ok: diags.length === 0,
    checkedXmlFiles: xmlCount,
    xsdChecked,
    diagnostics: diags,
  };
}
