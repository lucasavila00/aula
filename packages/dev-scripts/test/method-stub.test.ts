// The stub of `@beff/aula-method` that `aula site`, `aula web` and `aula timeline` load a
// workspace with (packages/aula-cli-src/src/workspace-load.ts) exports every name of the package:
// a video that imports one rule of the method by its name loads there too.
import { expect, test } from "vitest";

const source = (file: string): string => new URL(`../../${file}`, import.meta.url).href;

test("the stub of @beff/aula-method has every rule of the package", async () => {
  const method: unknown = await import(source("aula-method/src/index.ts"));
  const load: unknown = await import(source("aula-cli-src/src/workspace-load.ts"));
  if (typeof method !== "object" || method == null || typeof load !== "object" || load == null)
    throw new Error("the modules did not load");
  const names = Object.keys(method).filter((name) => name !== "paragraph" && name !== "rules" && name !== "method");
  expect(Reflect.get(load, "METHOD_RULES")).toEqual(names.toSorted());
  // `method` is not a rule: the stub gives it as a function that gives an empty part (#1402),
  // which the loading of a workspace whose theme.ts calls it exercises.
  expect(Object.keys(method)).toContain("method");
});
