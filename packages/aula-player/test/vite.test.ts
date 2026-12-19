// The chunks of the player build (vite.ts), from its manifest (`.vite/manifest.json` in
// packages/aula-cli/web/site/, which `pnpm install` builds): the player lite (`lite.html`) has no
// chunk of the page side of aula-voice (src/narrator/weights.ts, the read of the weight file). Only
// the player full (`index.html`) reaches it, with a dynamic import.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

/** One chunk of the manifest: the manifest keys of its static and dynamic imports. */
interface Chunk {
  imports?: readonly string[] | null | undefined;
  dynamicImports?: readonly string[] | null | undefined;
}

const MANIFEST = fileURLToPath(new URL("../../aula-cli/web/site/.vite/manifest.json", import.meta.url));

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the manifest of the build of this package
const manifest = JSON.parse(readFileSync(MANIFEST, "utf8")) as Record<string, Chunk>;

/** The manifest keys of each chunk that the page `page` can load: its entry, and each static or
 * dynamic import of a chunk that it loads. */
function reached(page: string): Set<string> {
  const found = new Set<string>();
  const visit = (key: string): void => {
    if (found.has(key)) return;
    found.add(key);
    const chunk = manifest[key];
    if (chunk == null) throw new Error(`the manifest has no chunk ${key}`);
    for (const next of [...(chunk.imports ?? []), ...(chunk.dynamicImports ?? [])]) visit(next);
  };
  visit(page);
  return found;
}

const WEIGHTS = "src/narrator/weights.ts";

test("only the player full reaches the read of aula-voice's weight file, with a dynamic import", () => {
  expect(manifest["index.html"]?.dynamicImports).toContain(WEIGHTS);
  expect(manifest["index.html"]?.imports).not.toContain(WEIGHTS);
  expect(reached("lite.html")).not.toContain(WEIGHTS);
});
