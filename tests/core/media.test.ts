import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { LionReportError } from "../../src/core/errors.ts";
import {
  createMediaBudgetTracker,
  inlineMediaFile,
  validateAndInlineMedia,
} from "../../src/core/media/inline.ts";

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "lr-media-"));
});

async function write(name: string, content: string | Buffer): Promise<void> {
  await writeFile(join(root, name), content);
}

async function expectMediaError(
  run: () => Promise<unknown>,
  code: string,
): Promise<LionReportError> {
  try {
    await run();
  } catch (error) {
    if (!(error instanceof LionReportError)) throw error;
    expect(error.code).toBe(code);
    expect(error.exitCode).toBe(1);
    return error;
  }
  throw new Error(`expected LionReportError ${code}`);
}

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const SAFE_SVG = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="8" height="8"/></svg>';
const UNLIMITED = { maxImageBytes: 0, maxTotalImageBytes: 0 };

describe("media inlining", () => {
  it("encodes every allowed format as data:<mime>;base64", async () => {
    const formats: readonly [string, string | Buffer, string][] = [
      ["a.png", PNG_BYTES, "image/png"],
      ["b.jpg", PNG_BYTES, "image/jpeg"],
      ["c.jpeg", PNG_BYTES, "image/jpeg"],
      ["d.webp", PNG_BYTES, "image/webp"],
      ["e.gif", PNG_BYTES, "image/gif"],
      ["f.svg", SAFE_SVG, "image/svg+xml"],
    ];
    for (const [name, content] of formats) await write(name, content);
    const results = await validateAndInlineMedia(
      formats.map(([name]) => name),
      { baseDir: root, ...UNLIMITED },
    );
    expect(results.map((r) => r.dataUri.slice(0, r.dataUri.indexOf(",")))).toEqual(
      formats.map(([, , mime]) => `data:${mime};base64`),
    );
    expect(results[0]?.bytes).toBe(PNG_BYTES.byteLength);
    expect(results[0]?.absolutePath).toBe(join(root, "a.png"));
  });

  it("rejects remote, data:, and absolute sources", async () => {
    for (const src of ["http://x/img.png", "https://x/img.png", "//cdn.example/img.png"]) {
      await expectMediaError(
        () => inlineMediaFile(src, root, createMediaBudgetTracker(UNLIMITED)),
        "remote-asset-forbidden",
      );
    }
    for (const src of ["data:image/png;base64,AAAA", "/etc/logo.png", "C:\\pics\\logo.png"]) {
      await expectMediaError(
        () => inlineMediaFile(src, root, createMediaBudgetTracker(UNLIMITED)),
        "absolute-asset-path-forbidden",
      );
    }
  });

  it("rejects unsupported extensions before touching the filesystem", async () => {
    for (const src of ["notes.txt", "clip.avi", "noext"]) {
      await expectMediaError(
        () => inlineMediaFile(src, root, createMediaBudgetTracker(UNLIMITED)),
        "unsupported-asset-format",
      );
    }
  });

  it("fails asset-not-found with the resolved absolute path", async () => {
    const error = await expectMediaError(
      () => inlineMediaFile("missing.png", root, createMediaBudgetTracker(UNLIMITED)),
      "asset-not-found",
    );
    expect(error.message).toContain(join(root, "missing.png"));
  });

  it("enforces per-file and cumulative budgets, honoring 0 as unlimited", async () => {
    await write("small.png", PNG_BYTES);
    await write("large.png", Buffer.alloc(64, 1));
    await expectMediaError(
      () =>
        inlineMediaFile(
          "small.png",
          root,
          createMediaBudgetTracker({ maxImageBytes: 4, maxTotalImageBytes: 0 }),
        ),
      "asset-size-exceeded",
    );
    const tracker = createMediaBudgetTracker({
      maxImageBytes: 0,
      maxTotalImageBytes: PNG_BYTES.byteLength + 16,
    });
    await inlineMediaFile("small.png", root, tracker);
    expect(tracker.usedTotalBytes).toBe(PNG_BYTES.byteLength);
    await expectMediaError(
      () => inlineMediaFile("large.png", root, tracker),
      "asset-size-exceeded",
    );
    const unlimited = await validateAndInlineMedia(["large.png"], { baseDir: root, ...UNLIMITED });
    expect(unlimited[0]?.bytes).toBe(64);
  });

  it("shares the cumulative budget across calls (primary + --alt)", async () => {
    await write("small.png", PNG_BYTES);
    const tracker = createMediaBudgetTracker({
      maxImageBytes: 0,
      maxTotalImageBytes: PNG_BYTES.byteLength + 4,
    });
    await validateAndInlineMedia(["small.png"], {
      baseDir: root,
      maxImageBytes: 1,
      maxTotalImageBytes: 1,
      budgetTracker: tracker,
    });
    await expectMediaError(
      () =>
        validateAndInlineMedia(["small.png"], {
          baseDir: root,
          ...UNLIMITED,
          budgetTracker: tracker,
        }),
      "asset-size-exceeded",
    );
  });

  it("scans SVG content for active content, case-insensitively", async () => {
    await write("ok.svg", SAFE_SVG);
    const [safe] = await validateAndInlineMedia(["ok.svg"], { baseDir: root, ...UNLIMITED });
    expect(safe?.dataUri.startsWith("data:image/svg+xml;base64,")).toBe(true);
    const evil: readonly [string, string][] = [
      ["script.svg", "<svg><script>alert(1)</script></svg>"],
      ["handler.svg", '<svg><rect width="1" height="1" onclick="alert(1)"/></svg>'],
      ["foreign.svg", "<svg><foreignObject><div>x</div></foreignObject></svg>"],
      ["jsuri.svg", '<svg><a href="javascript:alert(1)"><text>x</text></a></svg>'],
      ["uppercase.svg", "<svg><SCRIPT>alert(1)</SCRIPT></svg>"],
    ];
    for (const [name, content] of evil) await write(name, content);
    for (const [name] of evil) {
      await expectMediaError(
        () => inlineMediaFile(name, root, createMediaBudgetTracker(UNLIMITED)),
        "unsafe-svg-forbidden",
      );
    }
  });
});
