// The numbers that the engine takes: for each function of engine.wit, the arguments with a number in them, their
// shape and their names in the words of the author. src/number-gate.ts refuses a number that is not finite with
// this table, so a new function of the WIT has the check at once.
//
// The name of the call comes from the WIT: a function that gives an object is a class (`regular-polygon` is
// `RegularPolygon`), a method of an object is `Mobject.x`, and each other function has its own name. Where that is
// not what the author writes, the documentation of the function has the line "The call of the author is `X`.". `{x}`
// in that name is the value of the argument `x`. A function with an argument `param` names its number by it.
import type { NumberCall, NumberShape } from "../src/number-gate.ts";

/** The records of options: the author writes their fields with no name before them. */
const OPTIONS = new Set(["options", "settings", "style", "change"]);

/** The numbers of the WIT that JavaScript has as a number. */
const WHOLE = new Set(["u8", "u16", "u32"]);

/** The types with no number of an author. JavaScript has a 64-bit number as a bigint, which is always whole, and
 * only the engine writes the lists of `s32`. */
const NO_NUMBER = new Set(["string", "bool", "u64", "s64", "s32", "_", ""]);

const camel = (name: string): string =>
  name.replace("%", "").replaceAll(/-(.)/g, (_, letter: string) => letter.toUpperCase());
const pascal = (name: string): string => camel(`-${name}`);

/** The parts of `text` between the commas that are in no bracket. */
function parts(text: string): string[] {
  const out = [""];
  let depth = 0;
  for (const c of text) {
    if (c === "<" || c === "(") depth++;
    if (c === ">" || c === ")") depth--;
    if (c === "," && depth === 0) out.push("");
    else out[out.length - 1] += c;
  }
  return out.map((part) => part.trim()).filter((part) => part !== "");
}

/** The name and the type of `name: type`. */
function named(field: string): [string, string] {
  const at = field.indexOf(":");
  return [field.slice(0, at).trim(), field.slice(at + 1).trim()];
}

/** `src/generated/number-arguments.ts` for the text of engine.wit. */
export function numberArgumentsSource(wit: string): string {
  const code = wit.replaceAll(/\/\/.*/g, "");
  const aliases = new Map(
    [...code.matchAll(/\btype ([\w-]+) = ([^;]+);/g)].map(([, name = "", type = ""]) => [name, type]),
  );
  const records = new Map(
    [...code.matchAll(/\brecord ([\w-]+) \{([^}]*)\}/g)].map(([, name = "", body = ""]) => [name, body]),
  );
  const variants = new Map(
    [...code.matchAll(/\bvariant ([\w-]+) \{([^}]*)\}/g)].map(([, name = "", body = ""]) => [name, body]),
  );

  /** The types that are a name: a resource or one of a set. */
  const names = new Set([...code.matchAll(/\b(?:resource|enum) ([\w-]+)/g)].map(([, name]) => name));

  /** The shape of the numbers in `type`; undefined when it has none. An unknown type is an error: its numbers would
   * have no check. */
  const shapeOf = (type: string): NumberShape | null | undefined => {
    if (type === "f64" || type === "f32") return "number";
    if (type === "point") return "point";
    if (WHOLE.has(type)) return "whole";
    const alias = aliases.get(type);
    if (alias != null) return shapeOf(alias);
    const [, outer, inner = ""] = /^([\w-]+)<(.*)>$/s.exec(type) ?? [];
    if (outer === "option" || outer === "list") {
      const of = shapeOf(inner);
      if (of == null) return undefined;
      return outer === "option" ? { option: of } : { list: of };
    }
    if (outer === "tuple") {
      const of = parts(inner).map((part) => shapeOf(part));
      return of.every((shape) => shape == null) ? undefined : { tuple: of };
    }
    if (outer === "result") {
      const [ok = "", err = ""] = parts(inner);
      return casesOf([
        ["ok", ok],
        ["err", err],
      ]);
    }
    const record = records.get(type);
    if (record != null) {
      const fields = parts(record).flatMap((field) => {
        const [name, of] = named(field);
        const shape = shapeOf(of);
        return shape == null ? [] : [[camel(name), OPTIONS.has(name) ? "" : camel(name), shape] as const];
      });
      return fields.length === 0 ? undefined : { record: fields };
    }
    const variant = variants.get(type);
    if (variant == null) {
      if (NO_NUMBER.has(type) || names.has(type) || outer === "borrow") return undefined;
      throw new Error(`engine.wit: number-arguments.ts does not know the type ${type}`);
    }
    return casesOf(
      parts(variant).map((one) => {
        const [, name = "", of = ""] = /^([\w%-]+)(?:\((.*)\))?$/s.exec(one) ?? [];
        return [name.replace("%", ""), of] as const;
      }),
    );
  };
  const casesOf = (cases: readonly (readonly [string, string])[]): NumberShape | null | undefined => {
    const found = cases.flatMap(([tag, type]) => {
      const shape = shapeOf(type);
      return shape == null ? [] : [[tag, shape] as const];
    });
    return found.length === 0 ? undefined : { variant: Object.fromEntries(found) };
  };
  /** True when `type` has an object of the author in it: the function makes it. */
  const makes = (type: string): boolean =>
    /\b(?:mobject|animation)-handle\b/.test(type) ||
    [...records].some(([name, body]) => new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(type) && makes(body));

  const calls: [string, NumberCall][] = [];
  let resource: string | null | undefined;
  let author: string | null | undefined;
  for (const line of wit.slice(wit.indexOf("interface engine {")).split("\n")) {
    resource = /^ {2}resource ([\w-]+)/.exec(line)?.[1] ?? (line === "  }" ? undefined : resource);
    const doc = /^\s*\/\/\/ (.*)$/.exec(line)?.[1];
    if (doc != null) {
      author = /^The call of the author is `(.+)`\.$/.exec(doc)?.[1] ?? author;
      continue;
    }
    const written = author;
    author = undefined;
    const [, name, list = "", result = ""] =
      /^\s*((?!func\b)[\w%-]+)(?:: (?:static )?func)?\((.*?)\)(?: -> (.*))?;$/.exec(line) ?? [];
    if (name == null) {
      if (!/\b(?:func|constructor)\b/.test(line.replace(/\/\/.*/, ""))) continue;
      throw new Error(`engine.wit: write this function on one line, so that its numbers get a check: ${line.trim()}`);
    }
    const params = parts(list).map(named);
    const at = (param: string): number => params.findIndex(([other]) => other === param);
    const own = at("param") === -1 ? undefined : `{${String(at("param"))}}`;
    const args = params.flatMap(([param, type], i) => {
      const shape = shapeOf(type);
      return shape == null ? [] : [[i, own ?? (OPTIONS.has(param) ? "" : camel(param)), shape] as const];
    });
    if (args.length === 0) continue;
    const derived =
      resource === "mobject-handle" ? `Mobject.${camel(name)}` : makes(result) ? pascal(name) : camel(name);
    const call = (written ?? derived).replaceAll(/\{([\w-]+)\}/g, (_, param: string) => {
      if (at(param) === -1) throw new Error(`engine.wit: ${name} has no argument ${param}`);
      return `{${String(at(param))}}`;
    });
    const place = params.findIndex(([, type]) => type === "location");
    calls.push([
      resource == null ? camel(name) : `${pascal(resource)}.${camel(name)}`,
      place === -1 ? { call, args } : { call, args, place },
    ]);
  }
  return [
    "// Written by scripts/engine-build.ts from crates/aula-engine/wit/engine.wit (scripts/number-arguments.ts).",
    "// Do not edit: `pnpm build:engine` replaces it.",
    'import type { NumberCall } from "../number-gate.ts";',
    "",
    "/** The numbers that each function of the engine takes, by its name in JavaScript. */",
    "export const NUMBER_ARGUMENTS: Readonly<Record<string, NumberCall>> = {",
    ...calls.map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)},`),
    "};",
    "",
  ].join("\n");
}
