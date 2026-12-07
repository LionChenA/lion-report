import { z } from "zod";
import { defineReportPrimitive } from "./define.ts";
import type { PrimitiveDefinition } from "../types.ts";

const CALLOUT_TONES = ["neutral", "info", "verdict", "caution", "danger"] as const;
const KPI_TONES = ["neutral", "success", "caution", "danger"] as const;
const TIMELINE_STATUSES = ["done", "active", "pending", "blocked"] as const;
const DECISION_STATUSES = ["approved", "proposed", "rejected", "superseded"] as const;
const FIGURE_WIDTHS = ["prose", "wide", "full"] as const;

const kpiItemSchema = z.strictObject({
  label: z.string().min(1),
  value: z.string().min(1),
  delta: z.string().min(1).optional(),
  tone: z.enum(KPI_TONES).optional(),
  note: z.string().min(1).optional(),
});

const timelineItemSchema = z.strictObject({
  date: z.string().min(1),
  title: z.string().min(1),
  status: z.enum(TIMELINE_STATUSES).optional(),
  detail: z.string().min(1).optional(),
});

const def = (d: PrimitiveDefinition): PrimitiveDefinition => defineReportPrimitive(d);

export const BUILTIN_PRIMITIVES: readonly PrimitiveDefinition[] = Object.freeze([
  def({
    name: "Callout",
    kind: "block",
    description: "Themed advisory block for notes, verdicts, and warnings.",
    propsSchema: z.strictObject({
      tone: z.enum(CALLOUT_TONES).default("info"),
      title: z.string().min(1).optional(),
    }),
    slots: "markdown",
    tokens: [
      "colors.card",
      "colors.foreground",
      "colors.border",
      "colors.muted",
      "colors.primary",
      "colors.accent",
      "colors.destructive",
      "rounded.md",
      "spacing.md",
    ],
    example: '<Callout tone="caution" title="Watch out">Body text.</Callout>',
  }),
  def({
    name: "KpiGrid",
    kind: "block",
    description: "Grid of 1-8 KPI metric cards with semantic tones.",
    propsSchema: z.strictObject({
      columns: z.union([z.literal(2), z.literal(3), z.literal(4)]).optional(),
      items: z.array(kpiItemSchema).min(1).max(8),
    }),
    slots: "none",
    tokens: [
      "colors.card",
      "colors.foreground",
      "colors.muted-foreground",
      "colors.border",
      "colors.primary",
      "colors.accent",
      "colors.destructive",
      "typography.heading",
      "typography.mono",
      "rounded.md",
      "spacing.md",
    ],
    example:
      '<KpiGrid columns={3} items={[{ label: "Build", value: "42s", delta: "-8s", tone: "success" }]} />',
  }),
  def({
    name: "Compare",
    kind: "block",
    description: "GFM table block with optional caption and column highlight.",
    propsSchema: z.strictObject({
      caption: z.string().min(1).optional(),
      highlight: z.number().int().min(1).optional(),
      compact: z.boolean().default(false),
    }),
    slots: "gfm-table",
    tokens: [
      "colors.card",
      "colors.foreground",
      "colors.muted",
      "colors.muted-foreground",
      "colors.border",
      "colors.primary",
      "colors.accent",
      "rounded.md",
      "spacing.sm",
      "spacing.md",
    ],
    example: '<Compare caption="Before vs After">\n| A | B |\n|---|---|\n| 1 | 2 |\n</Compare>',
  }),
  def({
    name: "Timeline",
    kind: "block",
    description: "Chronological event list with per-item status.",
    propsSchema: z.strictObject({
      items: z.array(timelineItemSchema).min(1),
    }),
    slots: "none",
    tokens: [
      "colors.foreground",
      "colors.muted-foreground",
      "colors.border",
      "colors.primary",
      "colors.accent",
      "colors.destructive",
      "typography.mono",
      "spacing.sm",
      "spacing.md",
    ],
    example: '<Timeline items={[{ date: "2026-12-01", title: "Scaffold", status: "done" }]} />',
  }),
  def({
    name: "Decision",
    kind: "block",
    description: "Decision record block with approval status metadata.",
    propsSchema: z.strictObject({
      title: z.string().min(1),
      status: z.enum(DECISION_STATUSES).default("approved"),
      date: z.string().min(1).optional(),
      owner: z.string().min(1).optional(),
    }),
    slots: "markdown",
    tokens: [
      "colors.card",
      "colors.foreground",
      "colors.muted-foreground",
      "colors.border",
      "colors.primary",
      "colors.accent",
      "colors.destructive",
      "rounded.md",
      "spacing.md",
    ],
    example:
      '<Decision title="Use Vanilla" status="approved" date="2026-12-01">Rationale.</Decision>',
  }),
  def({
    name: "Figure",
    kind: "block",
    description: "Self-closing local-media figure with caption and source.",
    propsSchema: z.strictObject({
      src: z.string().min(1),
      alt: z.string().min(1),
      caption: z.string().min(1).optional(),
      source: z.string().min(1).optional(),
      width: z.enum(FIGURE_WIDTHS).default("prose"),
    }),
    slots: "none",
    tokens: [
      "colors.card",
      "colors.muted",
      "colors.muted-foreground",
      "colors.border",
      "rounded.md",
      "spacing.sm",
      "spacing.md",
    ],
    example: '<Figure src="./media/flow.png" alt="Data flow" />',
  }),
  def({
    name: "Badge",
    kind: "inline",
    description: "Inline status pill.",
    propsSchema: z.strictObject({
      tone: z.enum(["neutral", "info", "success", "caution", "danger"]).default("neutral"),
    }),
    slots: "inline-text",
    tokens: [
      "colors.muted",
      "colors.muted-foreground",
      "colors.primary",
      "colors.primary-foreground",
      "colors.accent",
      "colors.accent-foreground",
      "colors.destructive",
      "colors.destructive-foreground",
      "rounded.sm",
      "spacing.xs",
    ],
    example: 'Status: <Badge tone="success">shipped</Badge>',
  }),
]);
