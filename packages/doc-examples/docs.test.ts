// The documentation cannot drift from the code:
//
// - Each code block in README.md, docs/humans/*.md, docs/agents/*.md and the Markdown files of packages/aula-method is a copy of a checked file
//   (snippets.ts). When this check fails, run `node packages/doc-examples/fill.ts`.
// - Each relative link points to a file that exists.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, test } from "vitest";

import { PAGES, ROOT, blocks, snippet } from "./snippets.ts";

const all = PAGES.flatMap(blocks);

describe("code blocks are copies of checked files", () => {
  test.each(all.map((b) => [`${b.page}:${String(b.line)}`, b] as const))("%s", (_, b) => {
    if (b.language === "bash") return;
    expect(b.marker, "add a `<!-- snippet: <path>#<fragment> -->` line before the block").not.toBeNull();
    expect(b.text).toBe(snippet(b.marker ?? ""));
  });
});

test("relative links point to files that exist", () => {
  const broken: string[] = [];
  for (const page of PAGES) {
    const text = readFileSync(path.join(ROOT, page), "utf8");
    for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      const target = (m[1] ?? "").split("#")[0] ?? "";
      if (target === "" || /^[a-z]+:/.test(target)) continue;
      const file = target.startsWith("/") ? path.join(ROOT, target) : path.join(ROOT, path.dirname(page), target);
      if (!existsSync(file)) broken.push(`${page}: ${target}`);
    }
  }
  expect(broken).toEqual([]);
});
