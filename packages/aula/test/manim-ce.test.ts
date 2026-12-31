// `m` covers Manim CE's 2D API. manim-ce.json lists every public class, function, constant and
// option of Manim CE, with its CE signature (scripts/manim-ce.py makes it from the CE source).
// Each name must be in `m`, with its options and members, or in the out-of-scope table of
// manim-ce-scope.md. The other way, each name of `m`, of a mobject and of the scene is a CE name or
// in the table "Names that are not in Manim" of manim-ce-scope.md. The TypeScript compiler reads the types of
// `m`: an option is a parameter name or a property of the last parameter, and a member is a
// property of the instance type.
import { readFileSync } from "node:fs";

import { getCombinedModifierFlags } from "typescript/ast";
import {
  API,
  IndexKind,
  ModifierFlags,
  ModuleKind,
  ModuleResolutionKind,
  ScriptTarget,
  type Signature,
  type Symbol,
  SymbolFlags,
  type Type,
} from "typescript/sync";
import { expect, test } from "vitest";

import * as m from "../src/manim.ts";
import { videoRun } from "../src/commands.ts";
import { pageEngine } from "aula-engine/test";

interface Entry {
  name: string;
  ce: string;
  module?: string | null | undefined;
  kind: string;
  signature: string;
  options?: string[] | null | undefined;
  members?: Entry[] | null | undefined;
  bases?: string[] | null | undefined;
  attributes?: string[] | null | undefined;
}

const here = new URL(".", import.meta.url);
const list: { names: Entry[] } = JSON.parse(readFileSync(new URL("../manim-ce.json", here), "utf8"));
const scope = readFileSync(new URL("manim-ce-scope.md", here), "utf8");

/** The keys of the out-of-scope table of manim-ce-scope.md: each backticked name in the first column. */
function outOfScope(): Set<string> {
  const section = scope.split("\n## Out of scope\n")[1]?.split("\n## ")[0] ?? "";
  const keys = new Set<string>();
  for (const line of section.split("\n")) {
    const first = /^\| (.+?) \| .+ \|$/.exec(line)?.[1];
    if (first == null || first === "CE names" || first.startsWith("---")) continue;
    for (const k of first.matchAll(/`([^`]+)`/g)) keys.add(k[1] ?? "");
  }
  return keys;
}

const manim = new URL("../src/manim.ts", here).pathname;
/** The compiler is a process: it ends when this file is loaded, and the tests read what it gave. */
using compiler = new API();
using program = compiler.createProgram([manim], {
  allowImportingTsExtensions: true,
  noEmit: true,
  strict: true,
  target: ScriptTarget.ESNext,
  module: ModuleKind.NodeNext,
  moduleResolution: ModuleResolutionKind.NodeNext,
});
const { checker } = program.getProject();
const moduleSymbol = checker.getSymbolOfSourceFile(manim);
const exported = new Map(
  (moduleSymbol == null ? [] : checker.getExportsOfModule(moduleSymbol)).map((s) => [s.name, s]),
);

function typeOf(symbol: Symbol): Type {
  const s = symbol.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
  return checker.getTypeOfSymbol(s);
}

/** The call and construct signatures of a value. */
function signatures(t: Type): readonly Signature[] {
  return [...t.getCallSignatures(), ...t.getConstructSignatures()];
}

/** CE parameter names that JavaScript reserves: the parameter at the same place covers them. */
const reserved = new Set(["function", "class", "default", "in", "new", "delete", "import", "export"]);

/** The object types of a parameter: its type without undefined, the members of a union, and
 * the items of a rest parameter. Arrays and tuples (points) are not option objects. */
function optionTypes(p: Symbol): Type[] {
  let pt = checker.getNonNullableType(checker.getTypeOfSymbol(p));
  if (checker.isArrayType(pt)) pt = checker.getIndexTypeOfType(pt, IndexKind.Number) ?? pt;
  const parts = pt.isUnionType() ? pt.getTypes() : [pt];
  return parts.filter((x) => !checker.isArrayType(x) && !checker.isTupleType(x));
}

/** True when some signature has a parameter `name`, or a parameter type with property `name`.
 * A leading underscore marks an unused positional parameter.
 * A reserved word at place `index` of the CE options is covered by a parameter at that place. */
function hasOption(t: Type, name: string, index: number): boolean {
  return signatures(t).some((sig) =>
    reserved.has(name)
      ? sig.getParameters().length > index
      : sig
          .getParameters()
          .some(
            (p) => p.name === name || p.name === `_${name}` || optionTypes(p).some((x) => x.getProperty(name) != null),
          ),
  );
}

/** The instance types of a value: what its signatures return. */
function instances(t: Type): Type[] {
  return signatures(t).map((sig) => sig.getReturnType());
}

function propertyType(owner: Type, name: string): Type | undefined | null {
  const p = owner.getProperty(name);
  return p == null ? undefined : checker.getTypeOfSymbol(p);
}

/** The CE names that are neither in `m` nor out of scope, in the order of manim-ce.json. */
function missing(): string[] {
  const skip = outOfScope();
  const out: string[] = [];
  for (const e of list.names) {
    if (skip.has(e.name) || (e.module != null && skip.has(e.module))) continue;
    const symbol = exported.get(e.name);
    if (symbol == null) {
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
      const mt = owners.map((o) => propertyType(o, member.name)).find((x) => x != null);
      if (mt == null) {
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

const missingNames = missing();

/** The CE names that `m` does not have yet (#181). Each change that adds names removes them here. */
const knownMissing: string[] = JSON.parse(readFileSync(new URL("../manim-ce-missing.json", here), "utf8"));

test("every Manim CE name is in m or in the out-of-scope table of manim-ce-scope.md", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(exported.size).toBeGreaterThan(100);
  expect(missingNames).toEqual(knownMissing);
});

test("every out-of-scope key names a CE name", async () => {
  await using _run = await videoRun(await pageEngine());
  const keys = new Set<string>();
  for (const e of list.names) {
    keys.add(e.name);
    if (e.module != null) keys.add(e.module);
    for (const o of e.options ?? []) keys.add(`${e.name}(${o})`);
    for (const member of e.members ?? []) {
      keys.add(`${e.name}.${member.name}`);
      for (const o of member.options ?? []) keys.add(`${e.name}.${member.name}(${o})`);
    }
  }
  expect([...outOfScope()].filter((k) => !keys.has(k))).toEqual([]);
});

// The other way: each name of `m`, of a mobject and of the scene `s` is a Manim CE name, or is in
// the table "Names that are not in Manim" of manim-ce-scope.md, with its reason. The names come from the
// types of `m`: the value exports of manim.ts and the public properties of the instance types.

/** The keys of the table "Names that are not in Manim" of manim-ce-scope.md. */
function aulaOnly(): Set<string> {
  const section = scope.split("\n## Names that are not in Manim\n")[1]?.split("\n## ")[0] ?? "";
  const keys = new Set<string>();
  for (const line of section.split("\n")) {
    const first = /^\| (.+?) \| .+ \|$/.exec(line)?.[1];
    if (first == null || first === "aula names" || first.startsWith("---")) continue;
    for (const k of first.matchAll(/`([^`]+)`/g)) keys.add(k[1] ?? "");
  }
  return keys;
}

const byName = new Map(list.names.map((e) => [e.name, e]));

/** The CE member and attribute names of class `name` and of its CE base classes. */
function ceMembers(name: string, seen: Set<string>): Set<string> {
  const out = new Set<string>();
  const e = byName.get(name);
  if (e == null || seen.has(name)) return out;
  seen.add(name);
  for (const member of e.members ?? []) out.add(member.name);
  for (const a of e.attributes ?? []) out.add(a);
  for (const base of e.bases ?? []) for (const n of ceMembers(base, seen)) out.add(n);
  return out;
}

/** The public property names of an instance type: no `#` field, no private or protected member,
 * no symbol. */
function publicProperties(t: Type): string[] {
  return t
    .getProperties()
    .filter((p) => !p.name.startsWith("__") && !p.name.startsWith("#"))
    .filter((p) => {
      const d = (p.valueDeclaration ?? p.declarations[0])?.resolve();
      const flags = d == null ? 0 : getCombinedModifierFlags(d);
      return (flags & (ModifierFlags.Private | ModifierFlags.Protected)) === 0;
    })
    .map((p) => p.name);
}

/** The instance type of the value export `name` of `m`. */
function instanceOf(name: string): Type | undefined | null {
  const symbol = exported.get(name);
  return symbol == null ? undefined : instances(typeOf(symbol))[0];
}

/** The names of `m`, of a mobject and of `s` that are not CE names. Each is the list of the
 * keys that name it: a member that several classes share is one name, and a key of the table
 * names one of these classes. A value export of `m` that is the class of what a CE name of `m`
 * makes (`m.Circle` makes a `CircleMobject`) counts as that CE name. */
function notManim(): string[][] {
  const out: string[][] = [];
  const made = new Set(
    [...exported.keys()]
      .filter((n) => byName.has(n))
      .flatMap((n) => {
        const symbol = exported.get(n);
        return symbol == null ? [] : instances(typeOf(symbol)).map((t) => t.getSymbol());
      }),
  );
  for (const [name, symbol] of exported) {
    const s = symbol.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
    if (!(s.flags & SymbolFlags.Value) || byName.has(name)) continue;
    const own = s.flags & SymbolFlags.Class ? instanceOf(name)?.getSymbol() : undefined;
    if (own == null || !made.has(own)) out.push([name]);
  }
  const mobject = instanceOf("Mobject");
  if (mobject == null) return [["Mobject"]];
  // The CE classes of `m` that make a mobject. A member of one is a Manim name of a mobject:
  // every aula mobject is also a VMobject, with its methods.
  const classes = [...exported.keys()].filter((n) => {
    const t = instanceOf(n);
    return byName.get(n)?.kind === "class" && t != null && checker.isTypeAssignableTo(t, mobject);
  });
  const ce = new Set(classes.flatMap((n) => [...ceMembers(n, new Set<string>())]));
  const base = new Set(publicProperties(mobject));
  for (const p of base) if (!ce.has(p)) out.push([`Mobject.${p}`]);
  const holders = new Map<string, string[]>();
  for (const name of classes) {
    const t = instanceOf(name);
    if (t == null || name === "Mobject") continue;
    for (const p of publicProperties(t)) {
      if (!base.has(p) && !ce.has(p)) holders.set(p, [...(holders.get(p) ?? []), `${name}.${p}`]);
    }
  }
  out.push(...holders.values());
  const scene = instanceOf("Scene");
  const ceScene = ceMembers("Scene", new Set<string>());
  for (const p of scene == null ? [] : publicProperties(scene)) if (!ceScene.has(p)) out.push([`Scene.${p}`]);
  return out;
}

const notManimNames = notManim();

test("every name of m, of a mobject and of the scene is a Manim CE name or in the aula-only table of manim-ce-scope.md", async () => {
  await using _run = await videoRun(await pageEngine());
  const allowed = aulaOnly();
  expect(notManimNames.filter((keys) => !keys.some((k) => allowed.has(k))).map((keys) => keys[0])).toEqual([]);
});

test("every key of the aula-only table names a name that is not in Manim CE", async () => {
  await using _run = await videoRun(await pageEngine());
  const names = new Set(notManimNames.flat());
  expect([...aulaOnly()].filter((k) => !names.has(k))).toEqual([]);
});

test("the colour and rate maths give Manim CE's values", async () => {
  await using _run = await videoRun(await pageEngine());
  // Manim CE: interpolate_color(BLACK, WHITE, 0.5).to_hex() is "#7F7F7F" (`int` truncates 127.5).
  expect(m.interpolateColor(m.BLACK, m.WHITE, 0.5)).toBe("#7F7F7F");
  // Manim CE: rush_into is in `unit_interval`, so rush_into(1.5) is 1.
  expect(m.rushInto(1.5)).toBe(1);
  expect(m.rushInto(1.5, 4)).toBe(1);
});
