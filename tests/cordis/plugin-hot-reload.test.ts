import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CordisPluginHost } from "../../src/cordis/index.ts";
import { ReportConfigSchema } from "../../src/core/config/index.ts";
import { LionReportError } from "../../src/core/errors.ts";

let workspace: string;

beforeEach(async () => {
  workspace = await realpath(await mkdtemp(join(tmpdir(), "lr-cordis-host-")));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

describe("Cordis 4 PluginHost transactional Fiber lifecycle & hot-reload", () => {
  it("mounts built-in plugins via ctx.use and coalesces feature & config updates inside report.batch()", async () => {
    const host = new CordisPluginHost({ projectRoot: workspace, devMode: true });
    let changeEvents = 0;
    const unsubscribe = host.report.onDidChange(() => {
      changeEvents += 1;
    });

    try {
      const initialCfg = ReportConfigSchema.parse({});
      await host.syncWithConfig(initialCfg);

      // Even though 4 built-in plugins mounted multiple hooks, `report.batch()` coalesced them to 1 event!
      expect(changeEvents).toBe(1);
      const hooks1 = host.getHooks();
      expect(hooks1.assetPacks).toHaveLength(11);
      expect(hooks1.codeBlockRenderers).toHaveLength(1);
      expect(hooks1.mathRenderers).toHaveLength(1);
      expect(hooks1.syntaxExtensions).toHaveLength(1);
      expect(hooks1.devServerEnhancer?.id).toBe("lion-report:dev-workbench");

      // Update KaTeX mode (`fiber.update`) + disable Shiki (`fiber.dispose`) in one batch
      const updatedCfg = ReportConfigSchema.parse({
        features: { shiki: false, katex: "mathml" },
      });
      await host.syncWithConfig(updatedCfg);
      expect(changeEvents).toBe(2);

      const hooks2 = host.getHooks();
      expect(hooks2.codeBlockRenderers).toHaveLength(0);
      expect(hooks2.mathRenderers).toHaveLength(1);
      const mathCss = await hooks2.mathRenderers?.[0]?.collectDocumentCss?.();
      expect(mathCss ?? "").not.toContain("data:font/woff2");

      // Disable KaTeX completely
      await host.syncWithConfig(
        ReportConfigSchema.parse({ features: { shiki: false, katex: false } }),
      );
      expect(host.getHooks().mathRenderers).toHaveLength(0);
      expect(host.getHooks().syntaxExtensions).toHaveLength(0);
    } finally {
      unsubscribe();
      await host.dispose();
    }
  });

  it("maps Zod 4 StandardSchema ValidationError to plugin-config-invalid (exit 2) and missing files to plugin-not-found (exit 2)", async () => {
    const pluginFile = join(workspace, "strict-plugin.mjs");
    await writeFile(
      pluginFile,
      [
        'import { z } from "zod";',
        "export default {",
        '  name: "strict-opt",',
        '  inject: ["report"],',
        "  Config: z.object({ tag: z.string().min(2) }).strict(),",
        "  apply(ctx, cfg) {",
        "    ctx.report.registerStyleOptimizer({",
        "      id: `opt:${cfg.tag}`,",
        "      priority: 20,",
        "      optimize: (css) => `${css}/*${cfg.tag}*/`,",
        "    });",
        "  },",
        "};",
      ].join("\n"),
      "utf8",
    );

    const host = new CordisPluginHost({ projectRoot: workspace });
    try {
      await expect(
        host.syncWithConfig(ReportConfigSchema.parse({ plugins: ["./nope.mjs"] })),
      ).rejects.toMatchObject({
        code: "plugin-not-found",
        exitCode: 2,
      });

      await expect(
        host.syncWithConfig(ReportConfigSchema.parse({ plugins: ["@nonexistent/lr-plugin-xyz"] })),
      ).rejects.toMatchObject({
        code: "plugin-not-found",
        exitCode: 2,
      });

      try {
        await host.syncWithConfig(
          ReportConfigSchema.parse({ plugins: [["./strict-plugin.mjs", { tag: "x" }]] }),
        );
        expect.unreachable("Expected plugin-config-invalid");
      } catch (err) {
        expect(err).toBeInstanceOf(LionReportError);
        expect((err as LionReportError).code).toBe("plugin-config-invalid");
        expect((err as LionReportError).exitCode).toBe(2);
      }
    } finally {
      await host.dispose();
    }
  });

  it("atomically hot-reloads local plugin code and updates tuple config via fiber.update with zero leaked hooks", async () => {
    const pluginFile = join(workspace, "live-opt.mjs");
    await writeFile(
      pluginFile,
      [
        'import { z } from "zod";',
        "export const liveOpt = {",
        '  name: "live-opt",',
        '  inject: ["report"],',
        '  Config: z.object({ label: z.string().default("A") }).strict().default({ label: "A" }),',
        "  apply(ctx, cfg) {",
        "    ctx.report.registerStyleOptimizer({",
        "      id: `v1:${cfg.label}`,",
        "      priority: 15,",
        "      optimize: (css) => `${css}/*v1-${cfg.label}*/`,",
        "    });",
        "  },",
        "};",
      ].join("\n"),
      "utf8",
    );

    // Notice `live-opt.mjs` uses named export only (no default) -> tests `mod.default ?? mod` fallback?
    // Wait: `mod` is an ES Module Namespace `{ liveOpt: { apply... } }`, whereas `export default liveOpt` sets `mod.default`.
    await writeFile(
      pluginFile,
      `${await (await import("node:fs/promises")).readFile(pluginFile, "utf8")}\nexport default liveOpt;\n`,
      "utf8",
    );

    const host = new CordisPluginHost({ projectRoot: workspace });
    let emissions = 0;
    host.report.onDidChange(() => {
      emissions += 1;
    });

    try {
      await host.syncWithConfig(
        ReportConfigSchema.parse({ plugins: [["./live-opt.mjs", { label: "ONE" }]] }),
      );
      expect(host.getWatchedPluginFiles()).toEqual([pluginFile]);
      expect(host.getHooks().styleOptimizers?.map((o) => o.id)).toEqual(["v1:ONE"]);
      expect(emissions).toBe(1);

      // Config-only update -> `fiber.update()` swaps effect cleanly in 1 coalesced batch
      await host.syncWithConfig(
        ReportConfigSchema.parse({ plugins: [["./live-opt.mjs", { label: "TWO" }]] }),
      );
      expect(host.getHooks().styleOptimizers?.map((o) => o.id)).toEqual(["v1:TWO"]);
      expect(emissions).toBe(2);

      // Edit plugin source on disk -> `reloadLocalPlugin` disposes v1 fiber and mounts v2 fiber in 1 batch
      await writeFile(
        pluginFile,
        [
          'import { z } from "zod";',
          "export default {",
          '  name: "live-opt",',
          '  inject: ["report"],',
          '  Config: z.object({ label: z.string().default("A") }).strict().default({ label: "A" }),',
          "  apply(ctx, cfg) {",
          "    ctx.report.registerStyleOptimizer({",
          "      id: `v2:${cfg.label}`,",
          "      priority: 15,",
          "      optimize: (css) => `${css}/*v2-${cfg.label}*/`,",
          "    });",
          "  },",
          "};",
        ].join("\n"),
        "utf8",
      );

      expect(await host.reloadLocalPlugin(pluginFile)).toBe(true);
      expect(host.getHooks().styleOptimizers?.map((o) => o.id)).toEqual(["v2:TWO"]);
      expect(emissions).toBe(3);

      // Remove plugin from config -> 0 optimizers remain
      await host.syncWithConfig(ReportConfigSchema.parse({ plugins: [] }));
      expect(host.getHooks().styleOptimizers).toEqual([]);
      expect(host.getWatchedPluginFiles()).toEqual([]);
    } finally {
      await host.dispose();
    }
  });
});
