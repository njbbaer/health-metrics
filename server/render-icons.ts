// Renders drafts of icons as the chat's render tool does, into a PNG, and prints each one's visual
// center and extent. Drafts in the file are separated by blank lines. The saved icons come from
// the icons folder in DATA_DIR.

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examples, measure, sheet } from "./icons.ts";

const [draftsFile, out] = process.argv.slice(2);
if (!draftsFile || !out) {
  console.error(
    "Name a drafts file and a PNG, like `node server/render-icons.ts drafts.svg out.png`.",
  );
  process.exit(1);
}
const drafts = readFileSync(draftsFile, "utf8")
  .trim()
  .split(/\n\s*\n/);
writeFileSync(out, sheet(examples(join(process.env.DATA_DIR ?? ".", "icons")), drafts));
for (const [i, draft] of drafts.entries()) console.log(`Draft ${i + 1}: ${measure(draft)}`);
