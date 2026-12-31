// The table of the numbers that the engine takes comes from engine.wit; jco names the functions.
import { expect, test } from "vitest";

import { numberArgumentsSource } from "../scripts/number-arguments.ts";
import { NUMBER_ARGUMENTS } from "../src/generated/number-arguments.ts";
import { getEngine } from "../src/load.ts";
import { numberCheck } from "../src/number-gate.ts";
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

test("a list of whole numbers is checked when it is a normal array", () => {
  const check = numberCheck({ call: "Matrix", args: [[0, "rowLengths", { list: "whole" }]] });
  expect(check([[2, 2.5]])).toBe(
    "Matrix: rowLengths[1] must be a whole number from 0 to 4294967295; got the number 2.5",
  );
  expect(check([[2, 2]])).toBeUndefined();
  expect(check([Uint8Array.of(1, 2)])).toBeUndefined();
});

test("a function or a type that the script cannot read stops the build", () => {
  const source = (line: string) => () => numberArgumentsSource(`interface engine {\n  ${line}\n}`);
  expect(source("dot: func(x: f64);")()).toContain('"dot": {"call":"dot","args":[[0,"x","number"]]}');
  const one = "engine.wit: write this function on one line, so that its numbers get a check: ";
  expect(source("dot: func(\n    x: f64);")).toThrow(`${one}dot: func(`);
  expect(source("dot:\n    func(x: f64);")).toThrow(`${one}func(x: f64);`);
  expect(source("dot: func(x: f16);")).toThrow("engine.wit: number-arguments.ts does not know the type f16");
});
