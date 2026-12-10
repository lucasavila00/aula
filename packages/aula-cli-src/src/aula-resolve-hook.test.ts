import { mkdtempDisposableSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { expect, test } from "vitest";

import { load } from "./aula-resolve-hook.ts";

/** A `next` that names the URL it was given: the hook passed the module on. */
const next = (url: string) => Promise.resolve({ format: "module" as const, source: `next ${url}` });

test("an import with ?raw is the text of the file; other imports go to the next hook", async () => {
  using folder = mkdtempDisposableSync(path.join(os.tmpdir(), "aula-raw-"));
  const file = path.join(folder.path, "sample.ts");
  const text = 'export const s = "a `b` \\n";\n';
  writeFileSync(file, text);
  const url = pathToFileURL(file).href;
  const context = { conditions: [], format: undefined, importAttributes: {} };

  const { source } = await load(`${url}?raw`, context, next);
  if (typeof source !== "string") throw new Error(`the source is not a string: ${typeof source}`);
  const module: unknown = await import(`data:text/javascript;base64,${btoa(source)}`);
  expect(Reflect.get(Object(module), "default")).toBe(text);
  expect((await load(url, context, next)).source).toBe(`next ${url}`);
});
