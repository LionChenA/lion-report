import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runCli } from "../src/bin/cli.ts";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const SHOWCASE_DIR = join(REPO_ROOT, "examples", "showcase");
const OUTPUT_HTML = join(SHOWCASE_DIR, "dist", "showcase.html");

mkdirSync(dirname(OUTPUT_HTML), { recursive: true });

const exitCode = await runCli(
  [
    "build",
    join(SHOWCASE_DIR, "report.en.mdx"),
    "--alt",
    join(SHOWCASE_DIR, "report.zh.mdx"),
    "-o",
    OUTPUT_HTML,
  ],
  { cwd: SHOWCASE_DIR },
);

if (exitCode !== 0) {
  process.exit(exitCode);
}
