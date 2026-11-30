// The documentation cannot drift from the code:
//
// - Each code block in README.md, docs/*.md and GUIDE.md is a copy of a checked file
//   (snippets.ts). When this check fails, run `node packages/doc-examples/fill.ts`.
// - Each relative link points to a file that exists.
// - docs/errors.md lists every diagnostic code of the code, and no other code.
import { existsSync, readdirSync, readFileSync } from "node:fs";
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

// Codes in the code that are not diagnostics a user sees: the engine's internal callback
// signal, the placeholder in a message, the test fixture's own code, and the chapter codes
// that runScene cannot reach (it always calls the chapter row first).
const NOT_LISTED = new Set([
  "E-JS-CALLBACK",
  "E-KIT-SOMETHING",
  "E-KIT-UNKNOWN-THING",
  "E-SCENE-CHAPTER",
  "E-SCENE-NO-CHAPTER",
]);

function codeFiles(folder: string, extension: string): string[] {
  return readdirSync(path.join(ROOT, folder), { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && e.name.endsWith(extension))
    .map((e) => path.join(e.parentPath, e.name))
    .filter(
      (f) => !["node_modules", "generated", "dist", "target"].some((s) => f.includes(`${path.sep}${s}${path.sep}`)),
    );
}

test("docs/errors.md lists every diagnostic code, and no other code", () => {
  const sources = [
    ...codeFiles("crates", ".rs"),
    ...["packages/lonim", "packages/lonim-cli", "packages/example-kit"].flatMap((p) => codeFiles(p, ".ts")),
  ];
  const inCode = new Set<string>();
  for (const file of sources) {
    for (const m of readFileSync(file, "utf8").matchAll(/"([EW]-[A-Z0-9]+(?:-[A-Z0-9]+)*)"/g)) {
      if (!NOT_LISTED.has(m[1] ?? "")) inCode.add(m[1] ?? "");
    }
  }
  const page = readFileSync(path.join(ROOT, "docs/errors.md"), "utf8");
  const listed = new Set([...page.matchAll(/^### `([EW]-[A-Z0-9-]+)`/gm)].map((m) => m[1] ?? ""));
  expect([...inCode].filter((c) => !listed.has(c)).toSorted(), "codes in the code, not in docs/errors.md").toEqual([]);
  expect([...listed].filter((c) => !inCode.has(c)).toSorted(), "codes in docs/errors.md, not in the code").toEqual([]);
});
