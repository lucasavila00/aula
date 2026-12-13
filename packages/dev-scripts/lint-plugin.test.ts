// The `aula/no-useless-type-alias` rule of ./lint-plugin.ts, driven with plain fake AST nodes:
// the rule's visitors are called in traversal order (the export of a file first when it wraps
// a declaration, `Program:exit` last) and the reported problems are collected. No oxlint
// runtime and no mocks: the fake context is a plain object with a `report` that records.
import { expect, test } from "vitest";

import plugin from "./lint-plugin.ts";

const rule = plugin.rules["no-useless-type-alias"];

const identifier = (name: string) => ({ type: "Identifier", name });

/** A fake `type <name> = ...` declaration; by default the one-to-one form `type <name> = Orig`. */
function alias(
  name: string,
  options: { generic?: boolean; parameterized?: boolean; qualified?: boolean; structured?: boolean } = {},
) {
  return {
    type: "TSTypeAliasDeclaration",
    id: identifier(name),
    typeAnnotation: options.structured
      ? { type: "TSUnionType" }
      : {
          type: "TSTypeReference",
          typeName: options.qualified ? { type: "TSQualifiedName" } : identifier("Orig"),
          ...(options.parameterized ? { typeArguments: {} } : {}),
        },
    ...(options.generic ? { typeParameters: {} } : {}),
  };
}

/** A fake `interface <name> extends Orig ...`; by default empty, extending only `Orig`. */
function iface(
  name: string,
  options: { generic?: boolean; genericHeritage?: boolean; members?: boolean; parents?: number } = {},
) {
  const heritage = (parent: string) => ({
    type: "TSInterfaceHeritage",
    expression: identifier(parent),
    ...(options.genericHeritage && parent === "Orig" ? { typeArguments: {} } : {}),
  });
  return {
    type: "TSInterfaceDeclaration",
    id: identifier(name),
    extends: ["Orig", "Other"].slice(0, options.parents ?? 1).map(heritage),
    body: { type: "TSInterfaceBody", body: options.members ? [{ type: "TSPropertySignature" }] : [] },
    ...(options.generic ? { typeParameters: {} } : {}),
  };
}

/** A fake `export <declaration>`. */
const inlineExport = (declaration: { type: string }) => ({
  type: "ExportNamedDeclaration",
  declaration,
  specifiers: [],
  source: null,
});

/** A fake `export { <local> as <exported> }`, with a `from` source when `source` is given. */
function exportList(local: string, exported: string = local, source: { type: string } | null = null) {
  return {
    type: "ExportNamedDeclaration",
    specifiers: [{ type: "ExportSpecifier", local: identifier(local), exported: identifier(exported) }],
    source,
  };
}

const FILE = "/repo/packages/aula-core/src/engine.ts";

/** The problems the rule reports for the fake nodes `nodes` of `filename`, in traversal order. */
function run(filename: string, nodes: readonly { type: string }[]) {
  const reported: { name: string; message: string }[] = [];
  const visitors = rule.create({
    cwd: "/repo",
    filename,
    options: [],
    report: (problem) => {
      reported.push({ name: problem.node.id?.name ?? "", message: problem.message });
    },
  });
  if (!("Program:exit" in visitors)) return reported;
  for (const node of nodes) {
    switch (node.type) {
      case "ExportNamedDeclaration":
        visitors.ExportNamedDeclaration?.(node);
        break;
      case "TSTypeAliasDeclaration":
        visitors.TSTypeAliasDeclaration?.(node);
        break;
      case "TSInterfaceDeclaration":
        visitors.TSInterfaceDeclaration?.(node);
        break;
    }
  }
  visitors["Program:exit"]();
  return reported;
}

/** The names reported for one declaration node, in `filename` (the engine by default). */
function declared(node: { type: string }, filename: string = FILE) {
  return run(filename, [node]).map(({ name }) => name);
}

test("a one-to-one alias is reported, with the advice to use the original name", () => {
  const reported = run(FILE, [alias("Internal")]);
  expect(reported.map(({ name }) => name)).toEqual(["Internal"]);
  expect(reported[0]?.message).toBe("Avoid one-to-one type aliases. Use the original type name directly.");
});

test("an alias with type parameters, a parameterized target, a qualified name or another type is not", () => {
  expect(declared(alias("Generic", { generic: true }))).toEqual([]);
  expect(declared(alias("Parameterized", { parameterized: true }))).toEqual([]);
  expect(declared(alias("Qualified", { qualified: true }))).toEqual([]);
  expect(declared(alias("Structured", { structured: true }))).toEqual([]);
});

test("an exported alias is not reported, inline or by a list at the bottom, under its own or another name", () => {
  const inline = alias("Inline");
  expect(run(FILE, [inlineExport(inline), inline])).toEqual([]);
  const listed = alias("Listed");
  expect(run(FILE, [listed, exportList("Listed")])).toEqual([]);
  const renamed = alias("Internal");
  expect(run(FILE, [renamed, exportList("Internal", "Public")])).toEqual([]);
});

test("a re-export from another module does not exempt a declaration of this file with the same name", () => {
  const local = alias("Shared");
  expect(run(FILE, [local, exportList("Shared", "Shared", identifier("elsewhere"))]).map(({ name }) => name)).toEqual([
    "Shared",
  ]);
});

test("an empty interface extending one plain name is reported; its forms with meaning are not", () => {
  expect(declared(iface("Empty"))).toEqual(["Empty"]);
  expect(run(FILE, [iface("Exported"), exportList("Exported")])).toEqual([]);
  expect(declared(iface("WithMembers", { members: true }))).toEqual([]);
  expect(declared(iface("Generic", { generic: true }))).toEqual([]);
  expect(declared(iface("GenericHeritage", { genericHeritage: true }))).toEqual([]);
  expect(declared(iface("TwoParents", { parents: 2 }))).toEqual([]);
});

test("the index file of a package is not reported, and a fixture index file is", () => {
  expect(declared(alias("InIndex"), "/repo/packages/aula-core/src/index.ts")).toEqual([]);
  expect(declared(alias("InFixture"), "/repo/packages/aula-cli-src/src/fixtures/notes/index.ts")).toEqual([
    "InFixture",
  ]);
});
