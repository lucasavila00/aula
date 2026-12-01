// `m` covers Manim CE's 2D API. manim-ce.json lists every public class, function, constant and
// option of Manim CE, with its CE signature (scripts/manim-ce.py makes it from the CE source).
// Each name must be in `m`, with its options and members, or in the out-of-scope table of
// docs/agents/api.md. The TypeScript compiler reads the types of `m`: an option is a parameter
// name or a property of the last parameter, and a member is a property of the instance type.
import { readFileSync, writeFileSync } from "node:fs";

import ts from "typescript";
import { expect, test } from "vitest";

interface Entry {
  name: string;
  ce: string;
  module?: string;
  kind: string;
  signature: string;
  options?: string[];
  members?: Entry[];
}

const here = new URL(".", import.meta.url);
const list: { names: Entry[] } = JSON.parse(readFileSync(new URL("../manim-ce.json", here), "utf8"));
const api = readFileSync(new URL("../../../docs/agents/api.md", here), "utf8");

/** The keys of the out-of-scope table of api.md: each backticked name in the first column. */
function outOfScope(): Set<string> {
  const section = api.split("\n## Out of scope\n")[1]?.split("\n## ")[0] ?? "";
  const keys = new Set<string>();
  for (const line of section.split("\n")) {
    const first = /^\| (.+?) \| .+ \|$/.exec(line)?.[1];
    if (first === undefined || first === "CE names" || first.startsWith("---")) continue;
    for (const k of first.matchAll(/`([^`]+)`/g)) keys.add(k[1] ?? "");
  }
  return keys;
}

const program = ts.createProgram([new URL("manim.ts", here).pathname], {
  allowImportingTsExtensions: true,
  noEmit: true,
  strict: true,
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
});
const checker = program.getTypeChecker();
const file = program.getSourceFile(new URL("manim.ts", here).pathname);
const moduleSymbol = file === undefined ? undefined : checker.getSymbolAtLocation(file);
const exported = new Map(
  (moduleSymbol === undefined ? [] : checker.getExportsOfModule(moduleSymbol)).map((s) => [s.name, s]),
);

function typeOf(symbol: ts.Symbol): ts.Type {
  const s = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
  return checker.getTypeOfSymbol(s);
}

/** The call and construct signatures of a value. */
function signatures(t: ts.Type): readonly ts.Signature[] {
  return [...t.getCallSignatures(), ...t.getConstructSignatures()];
}

/** CE parameter names that JavaScript reserves: the parameter at the same place covers them. */
const reserved = new Set(["function", "class", "default", "in", "new", "delete", "import", "export"]);

/** The object types of a parameter: its type without undefined, the members of a union, and
 * the items of a rest parameter. Arrays and tuples (points) are not option objects. */
function optionTypes(p: ts.Symbol): ts.Type[] {
  let pt = checker.getNonNullableType(checker.getTypeOfSymbol(p));
  if (checker.isArrayType(pt)) pt = checker.getIndexTypeOfType(pt, ts.IndexKind.Number) ?? pt;
  const parts = pt.isUnion() ? pt.types : [pt];
  return parts.filter((x) => !checker.isArrayType(x) && !checker.isTupleType(x));
}

/** True when some signature has a parameter `name`, or a parameter type with property `name`.
 * A reserved word at place `index` of the CE options is covered by a parameter at that place. */
function hasOption(t: ts.Type, name: string, index: number): boolean {
  return signatures(t).some((sig) =>
    reserved.has(name)
      ? sig.parameters.length > index
      : sig.parameters.some((p) => p.name === name || optionTypes(p).some((x) => x.getProperty(name) !== undefined)),
  );
}

/** The instance types of a value: what its signatures return. */
function instances(t: ts.Type): ts.Type[] {
  return signatures(t).map((sig) => sig.getReturnType());
}

function propertyType(owner: ts.Type, name: string): ts.Type | undefined {
  const p = owner.getProperty(name);
  return p === undefined ? undefined : checker.getTypeOfSymbol(p);
}

/** The CE names that are neither in `m` nor out of scope, in the order of manim-ce.json. */
function missing(): string[] {
  const skip = outOfScope();
  const out: string[] = [];
  for (const e of list.names) {
    if (skip.has(e.name) || (e.module !== undefined && skip.has(e.module))) continue;
    const symbol = exported.get(e.name);
    if (symbol === undefined) {
      out.push(e.name);
      continue;
    }
    const t = typeOf(symbol);
    for (const [i, o] of (e.options ?? []).entries()) {
      if (!skip.has(`${e.name}(${o})`) && !hasOption(t, o, i)) out.push(`${e.name}(${o})`);
    }
    const owners = e.kind === "namespace" ? [t] : instances(t);
    for (const member of e.members ?? []) {
      const key = `${e.name}.${member.name}`;
      if (skip.has(key)) continue;
      const mt = owners.map((o) => propertyType(o, member.name)).find((x) => x !== undefined);
      if (mt === undefined) {
        out.push(key);
        continue;
      }
      for (const [i, o] of (member.options ?? []).entries()) {
        if (!skip.has(`${key}(${o})`) && !hasOption(mt, o, i)) out.push(`${key}(${o})`);
      }
    }
  }
  return out;
}

/** The CE names that `m` does not have yet (#181). Each change that adds names removes them here. */
const knownMissing: string[] = JSON.parse(readFileSync(new URL("../manim-ce-missing.json", here), "utf8"));

test("every Manim CE name is in m or in the out-of-scope table of api.md", () => {
  expect(exported.size).toBeGreaterThan(100);
  if (process.env.DUMP) writeFileSync(process.env.DUMP, JSON.stringify(missing(), null, 1));
  expect(missing()).toEqual(knownMissing);
});

test("every out-of-scope key names a CE name", () => {
  const keys = new Set<string>();
  for (const e of list.names) {
    keys.add(e.name);
    if (e.module !== undefined) keys.add(e.module);
    for (const o of e.options ?? []) keys.add(`${e.name}(${o})`);
    for (const member of e.members ?? []) {
      keys.add(`${e.name}.${member.name}`);
      for (const o of member.options ?? []) keys.add(`${e.name}.${member.name}(${o})`);
    }
  }
  expect([...outOfScope()].filter((k) => !keys.has(k))).toEqual([]);
});
