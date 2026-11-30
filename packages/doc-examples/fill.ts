// Writes each marked code block of the documentation again from its snippet (snippets.ts):
// `node packages/doc-examples/fill.ts`.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { PAGES, ROOT, blocks, snippet } from "./snippets.ts";

for (const page of PAGES) {
  const file = path.join(ROOT, page);
  const lines = readFileSync(file, "utf8").split("\n");
  // From the last block up, so that the line numbers of the earlier blocks stay valid.
  for (const b of blocks(page).toReversed()) {
    if (b.marker !== null) lines.splice(b.line, b.end - b.line, ...snippet(b.marker).split("\n"));
  }
  writeFileSync(file, lines.join("\n"));
}
