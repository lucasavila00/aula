// R2 is immutable (ADR 33, src/r2.ts): each write of the Worker to R2 has the options of `ifAbsent`
// (`If-None-Match: *`), and no code path deletes an R2 object. The test reads the source of the
// Worker: each call of `put` or `delete` on an R2 bucket (`BUNDLES` or `bucket`). The site store and the player store
// write no object the second time (upload.test.ts, player-files.test.ts).

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "vitest";

const SRC = join(import.meta.dirname, "../src");

/** Each call `<receiver>.<method>(…)` on an R2 bucket in the source of the Worker: its file and
 * its text up to the closing parenthesis. */
function r2Calls(method: string): { readonly file: string; readonly call: string }[] {
  const calls: { file: string; call: string }[] = [];
  for (const file of readdirSync(SRC).filter((name) => name.endsWith(".ts"))) {
    const source = readFileSync(join(SRC, file), "utf8");
    for (const match of source.matchAll(new RegExp(`\\b(?:BUNDLES|bucket)\\.${method}\\(`, "g"))) {
      let depth = 0;
      let end = match.index;
      for (; end < source.length; end += 1) {
        if (source[end] === "(") depth += 1;
        if (source[end] === ")") depth -= 1;
        if (source[end] === ")" && depth === 0) break;
      }
      calls.push({ file, call: source.slice(match.index, end + 1) });
    }
  }
  return calls;
}

test("each R2 put of the Worker writes only a key that R2 does not have", () => {
  const puts = r2Calls("put");
  expect(puts.length).toBeGreaterThan(8);
  const unconditional = puts.filter(({ call }) => !call.includes("ifAbsent()"));
  expect(unconditional).toEqual([]);
});

test("no code path of the Worker deletes an R2 object", () => {
  expect(r2Calls("delete")).toEqual([]);
});
