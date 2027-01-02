import { z } from "zod";
import { resolvePrimitiveJsonSchema } from "../catalog/validator.ts";
import type { PrimitiveDefinition, ReportLang } from "../types.ts";

export interface PropDocRow {
  readonly name: string;
  readonly typeSummary: string;
  readonly required: boolean;
  readonly defaultText: string;
  readonly enumValues: readonly string[];
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toRawJsonSchema(
  schemaOrJson: z.ZodType | Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  if (schemaOrJson instanceof z.ZodType) {
    return z.toJSONSchema(schemaOrJson, { io: "input" }) as Readonly<Record<string, unknown>>;
  }
  return schemaOrJson;
}

function collectEnumLiterals(prop: unknown): readonly string[] {
  if (!isRecord(prop)) return [];
  if (Array.isArray(prop["enum"])) return prop["enum"].map((v) => String(v));
  if (prop["const"] !== undefined) return [String(prop["const"])];
  if (Array.isArray(prop["anyOf"])) {
    const out: string[] = [];
    for (const branch of prop["anyOf"]) {
      for (const item of collectEnumLiterals(branch)) {
        if (!out.includes(item)) out.push(item);
      }
    }
    return out;
  }
  return [];
}

function summarizePropType(prop: unknown): string {
  if (!isRecord(prop)) return "unknown";
  const enums = collectEnumLiterals(prop);
  if (enums.length > 0) return enums.map((v) => `"${v}"`).join(" \\| ");
  const rawType = prop["type"];
  if (rawType === "array") {
    const itemEnums = collectEnumLiterals(prop["items"]);
    return itemEnums.length > 0 ? `Array<${itemEnums.join("\\|")}>` : "Array<object>";
  }
  if (Array.isArray(rawType)) return rawType.map((v) => String(v)).join(" \\| ");
  return typeof rawType === "string" ? rawType : "unknown";
}

export function extractSchemaPropRows(
  schemaOrJson: z.ZodType | Readonly<Record<string, unknown>>,
): readonly PropDocRow[] {
  const raw = toRawJsonSchema(schemaOrJson);
  const props = isRecord(raw) && isRecord(raw["properties"]) ? raw["properties"] : {};
  const reqList = isRecord(raw) && Array.isArray(raw["required"]) ? raw["required"] : [];
  const requiredSet = new Set(reqList.filter((x): x is string => typeof x === "string"));
  return Object.entries(props).map(([name, prop]) => {
    const defVal = isRecord(prop) ? prop["default"] : undefined;
    return {
      name,
      typeSummary: summarizePropType(prop),
      required: requiredSet.has(name) && defVal === undefined,
      defaultText: defVal === undefined ? "-" : JSON.stringify(defVal),
      enumValues: collectEnumLiterals(prop),
    };
  });
}

function findItemPropEnums(
  raw: Readonly<Record<string, unknown>>,
  itemField: string,
): readonly string[] {
  const props = isRecord(raw["properties"]) ? raw["properties"] : undefined;
  const itemsProp = props && isRecord(props["items"]) ? props["items"] : undefined;
  const itemObj = itemsProp && isRecord(itemsProp["items"]) ? itemsProp["items"] : undefined;
  const itemProps = itemObj && isRecord(itemObj["properties"]) ? itemObj["properties"] : undefined;
  return collectEnumLiterals(itemProps?.[itemField]);
}

function synthesizeCustomSpecimen(
  primitive: PrimitiveDefinition,
  rows: readonly PropDocRow[],
): string {
  const attrs: string[] = [];
  for (const row of rows) {
    if (row.enumValues[0] !== undefined) {
      attrs.push(`${row.name}=${JSON.stringify(row.enumValues[0])}`);
    } else if (row.typeSummary.startsWith("Array")) {
      attrs.push(`${row.name}={[]}`);
    } else if (row.typeSummary.includes("number") || row.typeSummary.includes("integer")) {
      attrs.push(`${row.name}={42}`);
    } else if (row.typeSummary.includes("boolean")) {
      attrs.push(`${row.name}={true}`);
    } else {
      attrs.push(`${row.name}=${JSON.stringify(row.name === "label" ? "Metric" : "Sample")}`);
    }
  }
  const attrStr = attrs.length > 0 ? ` ${attrs.join(" ")}` : "";
  if (primitive.slots === "none") return `<${primitive.name}${attrStr} />`;
  if (primitive.slots === "gfm-table") {
    return `<${primitive.name}${attrStr}>\n\n| Key | Value |\n| --- | --- |\n| Sample | Ready |\n\n</${primitive.name}>`;
  }
  if (primitive.slots === "inline-text") {
    return `Inline specimen: <${primitive.name}${attrStr}>sample</${primitive.name}>`;
  }
  return `<${primitive.name}${attrStr}>\nCustom primitive markdown slot specimen.\n</${primitive.name}>`;
}

function buildBuiltinSpecimens(
  primitive: PrimitiveDefinition,
  rawJsonSchema: Readonly<Record<string, unknown>>,
  rows: readonly PropDocRow[],
  lang: ReportLang,
  svgRelPath: string,
): string | undefined {
  const zh = lang === "zh" || lang.startsWith("zh-");
  switch (primitive.name) {
    case "Callout": {
      const tones = rows.find((r) => r.name === "tone")?.enumValues ?? ["info"];
      return tones
        .map(
          (tone) =>
            `<Callout tone="${tone}" title="Callout · tone=${tone}">\n${zh ? `语义提示块 \`${tone}\` 变体，使用 L1 令牌自动适配亮暗对比度。` : `Advisory block in \`${tone}\` tone using L1 semantic tokens across light and dark modes.`}\n</Callout>`,
        )
        .join("\n\n");
    }
    case "KpiGrid": {
      const tones = findItemPropEnums(rawJsonSchema, "tone");
      const items = (tones.length > 0 ? tones : ["neutral", "success", "caution", "danger"]).map(
        (tone, idx) =>
          `{ label: "${tone.toUpperCase()}", value: "${String((idx + 1) * 24)}ms", delta: "${idx % 2 === 0 ? "-12%" : "+4%"}", tone: "${tone}", note: "tone=${tone}" }`,
      );
      return [
        `<KpiGrid columns={4} items={[${items.join(", ")}]} />`,
        `<KpiGrid columns={2} items={[${items.slice(0, 2).join(", ")}]} />`,
      ].join("\n\n");
    }
    case "Compare":
      return [
        `<Compare caption="${zh ? "标准多列高亮对比表 (highlight=2, sortable=true)" : "Highlighted sortable comparison matrix (highlight=2, sortable=true)"}" highlight={2} sortable={true}>\n\n| ${zh ? "方案" : "Approach"} | Core-Shell 1A | ${zh ? "前端岛屿运行时" : "Client Islands"} | ${zh ? "手写 HTML" : "Ad-hoc HTML"} |\n| --- | --- | --- | --- |\n| ${zh ? "客户端框架负载" : "Client Framework JS"} | 0 KB | 45-150 KB | ${zh ? "不可控" : "Unbounded"} |\n| ${zh ? "离线单文件保证" : "Offline Single-File"} | Single-File Guard | ${zh ? "外链分包" : "Split chunks"} | ${zh ? "易漂移" : "Drifts"} |\n\n</Compare>`,
        `<Compare caption="${zh ? "紧凑模式对比表 (compact=true, highlight=1)" : "Compact comparison mode (compact=true, highlight=1)"}" highlight={1} compact={true}>\n\n| Tier | ${zh ? "资产解析来源" : "Resolution Source"} |\n| --- | --- |\n| Tier 1-2 | CLI / \`.lion-report/\` |\n| Tier 3-4 | Cordis Plugins / Built-in \`assets/\` |\n\n</Compare>`,
      ].join("\n\n");
    case "Timeline": {
      const statuses = findItemPropEnums(rawJsonSchema, "status");
      const list = (statuses.length > 0 ? statuses : ["done", "active", "pending", "blocked"]).map(
        (status, idx) =>
          `{ date: "Step 0${String(idx + 1)}", title: "status=${status}", status: "${status}", detail: "${zh ? `阶段状态 ${status} 渲染样式` : `Lifecycle state ${status} specimen`}" }`,
      );
      return `<Timeline items={[${list.join(", ")}]} />`;
    }
    case "Decision": {
      const statuses = rows.find((r) => r.name === "status")?.enumValues ?? ["approved"];
      return statuses
        .map(
          (status) =>
            `<Decision title="Decision · status=${status}" status="${status}" date="2026-12-08" owner="architecture">\n${zh ? `架构裁决卡片在 \`${status}\` 状态下的徽章与边框表现。` : `Architecture decision record card rendered with \`${status}\` status.`}\n</Decision>`,
        )
        .join("\n\n");
    }
    case "Figure": {
      const widths = rows.find((r) => r.name === "width")?.enumValues ?? ["prose", "wide", "full"];
      return widths
        .map(
          (width) =>
            `<Figure src="${svgRelPath}" alt="width=${width}" caption="Figure · width=${width}" source="S-02 Base64 data-URI" width="${width}" />`,
        )
        .join("\n\n");
    }
    case "Badge": {
      const tones = rows.find((r) => r.name === "tone")?.enumValues ?? ["neutral"];
      const chips = tones.map((t) => `<Badge tone="${t}">${t}</Badge>`).join(" · ");
      return `${zh ? "行内状态徽章全枚举" : "Inline badge tones"}: ${chips}`;
    }
    default:
      return undefined;
  }
}

export function renderPrimitiveGuideSection(
  primitive: PrimitiveDefinition,
  lang: ReportLang,
  svgRelPath: string,
  isBuiltin: boolean,
): string {
  const zh = lang === "zh" || lang.startsWith("zh-");
  const rawJsonSchema = resolvePrimitiveJsonSchema(primitive);
  const rows = extractSchemaPropRows(rawJsonSchema);
  const specimens =
    buildBuiltinSpecimens(primitive, rawJsonSchema, rows, lang, svgRelPath) ??
    (primitive.example !== undefined
      ? primitive.example
      : synthesizeCustomSpecimen(primitive, rows));
  const snippet = primitive.example ?? synthesizeCustomSpecimen(primitive, rows);
  const originLabel = isBuiltin
    ? zh
      ? "内置原语"
      : "Built-in"
    : zh
      ? "项目/插件自定义原语"
      : "Custom Primitive";
  const propHeader = zh
    ? "| 属性 | 类型 / 枚举值 | 必填 | 默认值 |\n| --- | --- | --- | --- |"
    : "| Prop | Type / Enum | Required | Default |\n| --- | --- | --- | --- |";
  const propLines =
    rows.length > 0
      ? rows
          .map(
            (r) =>
              `| \`${r.name}\` | \`${r.typeSummary}\` | ${r.required ? (zh ? "是" : "Yes") : zh ? "否" : "No"} | \`${r.defaultText}\` |`,
          )
          .join("\n")
      : zh
        ? "| *(无属性)* | - | - | - |"
        : "| *(none)* | - | - | - |";

  return [
    `### \`${primitive.name}\` (${originLabel} · \`${primitive.kind}\`)`,
    "",
    `${primitive.description}`,
    "",
    specimens,
    "",
    `<details>`,
    `<summary>${zh ? `查看 ${primitive.name} 的受控 MDX 写法与 Props 契约` : `Inspect ${primitive.name} Controlled MDX Usage & Props Schema`}</summary>`,
    "",
    `- **Slot**: \`${primitive.slots}\` · **L1 Tokens**: ${primitive.tokens.map((t) => `\`${t}\``).join(", ")}`,
    "",
    propHeader,
    propLines,
    "",
    "```mdx",
    snippet,
    "```",
    "",
    `</details>`,
  ].join("\n");
}
