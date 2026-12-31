// The table of the numbers that the engine takes comes from engine.wit; jco names the functions.
import { expect, test } from "vitest";

import { NUMBER_ARGUMENTS } from "../src/generated/number-arguments.ts";
import { getEngine } from "../src/load.ts";
import { pageEngine } from "./page-engine.ts";

test("each function of the table is a function of the engine", async () => {
  const { engine } = getEngine(await pageEngine());
  const missing = Object.keys(NUMBER_ARGUMENTS).filter((key) => {
    const [name = "", method] = key.split(".");
    const found: unknown = Reflect.get(engine, name);
    if (method == null || typeof found !== "function") return typeof found !== "function";
    return method !== "constructor" && !(method in found.prototype || method in found);
  });
  expect(missing).toEqual([]);
});
