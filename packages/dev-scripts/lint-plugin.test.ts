// The nullish rules of `./lint-plugin.ts` (#1466, #1471): strict comparisons to `null` or
// `undefined` are reported (the loose `== null` / `!= null` match both), a nullish type
// must carry both spellings (a union with exactly one of them, and an optional declaration
// whose type carries neither, are reported; an optional method signature always is), and
// coalescing to `null` or `undefined` is reported, because it changes nothing. And
// `no-re-export` (#1468): re-exports are allowed only in a package's public entries (the
// files its `package.json` `exports` name, plus `manim.ts`), derived here from fake
// manifests passed as the rule's option. The visitors get plain fake nodes in the shapes
// oxlint hands them.
//
// The `aula/no-inline-iife` rule: a call whose callee is an inline arrow or function expression
// is reported, except inside a JSX expression container.
//
// The `aula/no-useless-type-alias` rule (#1472) is driven the same way, in traversal order with
// `Program:exit` last.
//
// `aula/no-inline-import-type`: an inline import type member expression (`import("./y").T`) is
// reported, wherever it appears; a bare import type (`import("./y")`, no qualifier) is not this
// pattern.
//
// `aula/no-default-parameters` (#1469): a direct default parameter is reported, except on the
// public surfaces -- the Manim CE API that `m` exports (the surface rooted in a fixture
// `manim.ts`) and each published package's entry surface (derived from fixture manifests and
// re-exports): their exported functions, the constructor and public methods of their exported
// classes, and the same shapes written as an exported const, a static assignment or an
// `Object.assign` callable are clean, while a private helper in the same file and an exported
// function outside the surfaces are reported. An optional (`?`) parameter with no initializer
// is never reported; with an initializer it follows the same exemption. A default nested in a
// destructured parameter is reported only for a React component's props in a `.tsx` file, as
// in q's rule.
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { expect, test } from "vitest";

import plugin from "./lint-plugin.ts";

interface FakeNode {
  type: string;
  value: unknown;
  name?: string | null | undefined;
  operator?: string | null | undefined;
  optional?: boolean | null | undefined;
  left?: FakeNode | null | undefined;
  right?: FakeNode | null | undefined;
  types?: readonly FakeNode[] | null | undefined;
  typeAnnotation?: FakeNode | null | undefined;
  elementType?: FakeNode | null | undefined;
  source?: FakeNode | null | undefined;
  specifiers?: readonly FakeNode[] | null | undefined;
  declaration?: FakeNode | null | undefined;
  declarations?: readonly FakeNode[] | null | undefined;
  id?: FakeNode | null | undefined;
  init?: FakeNode | null | undefined;
  local?: FakeNode | null | undefined;
  object?: FakeNode | null | undefined;
  property?: FakeNode | null | undefined;
  computed?: boolean | null | undefined;
  body?: FakeNode | readonly FakeNode[] | null | undefined;
  parent?: FakeNode | null | undefined;
  callee?:
    | {
        type: string;
        name?: string | null | undefined;
        object?: FakeNode | null | undefined;
        property?: FakeNode | null | undefined;
      }
    | null
    | undefined;
  arguments?: readonly FakeNode[] | null | undefined;
  expression?: FakeNode | null | undefined;
  extends?: readonly FakeNode[] | null | undefined;
  typeArguments?: FakeNode | null | undefined;
  typeName?: FakeNode | null | undefined;
  typeParameters?: FakeNode | null | undefined;
  qualifier?: FakeNode | null | undefined;
  params?: readonly FakeNode[] | null | undefined;
  key?: FakeNode | null | undefined;
  kind?: string | null | undefined;
  accessibility?: string | null | undefined;
  exported?: FakeNode | null | undefined;
  properties?: readonly FakeNode[] | null | undefined;
  elements?: readonly (FakeNode | null | undefined)[] | null | undefined;
}

const id = (name: string): FakeNode => ({ type: "Identifier", value: undefined, name });
const literal = (value: unknown): FakeNode => ({ type: "Literal", value });
const keyword = (type: string): FakeNode => ({ type, value: undefined });
const stringType: FakeNode = keyword("TSStringKeyword");
const nullType: FakeNode = keyword("TSNullKeyword");
const undefinedType: FakeNode = keyword("TSUndefinedKeyword");
const union = (...types: readonly FakeNode[]): FakeNode => ({ type: "TSUnionType", value: undefined, types });
const annotation = (inner: FakeNode): FakeNode => ({
  type: "TSTypeAnnotation",
  value: undefined,
  typeAnnotation: inner,
});
const paren = (inner: FakeNode): FakeNode => ({
  type: "TSParenthesizedType",
  value: undefined,
  typeAnnotation: inner,
});
const comparison = (operator: string, left: FakeNode, right: FakeNode): FakeNode => ({
  type: "BinaryExpression",
  value: undefined,
  operator,
  left,
  right,
});

/** The messages `no-strict-nullish-comparison` reports for `node`. */
function strictMessages(node: FakeNode): string[] {
  const messages: string[] = [];
  const visitors = plugin.rules["no-strict-nullish-comparison"].create({
    cwd: "",
    filename: "x.ts",
    options: [],
    report: (problem) => {
      messages.push(problem.message);
    },
  });
  visitors.BinaryExpression(node);
  return messages;
}

/** The visitors of `no-incomplete-nullish-types` and the messages they report into. */
function incomplete() {
  const messages: string[] = [];
  const visitors = plugin.rules["no-incomplete-nullish-types"].create({
    cwd: "",
    filename: "x.ts",
    options: [],
    report: (problem) => {
      messages.push(problem.message);
    },
  });
  return { messages, visitors };
}

test("strict comparisons to null or undefined are reported, on either side", () => {
  expect(strictMessages(comparison("===", id("x"), literal(null)))).toHaveLength(1);
  expect(strictMessages(comparison("===", literal(null), id("x")))[0]).toContain("`== null`");
  expect(strictMessages(comparison("!==", id("x"), id("undefined")))[0]).toContain("`!= null`");
  expect(strictMessages(comparison("===", id("x"), id("undefined")))).toHaveLength(1);
});

test("loose comparisons and comparisons to other values are not reported", () => {
  expect(strictMessages(comparison("==", id("x"), literal(null)))).toEqual([]);
  expect(strictMessages(comparison("!=", id("x"), id("undefined")))).toEqual([]);
  expect(strictMessages(comparison("===", id("x"), literal(0)))).toEqual([]);
  expect(strictMessages(comparison("===", id("x"), literal("")))).toEqual([]);
  expect(strictMessages(comparison("===", id("x"), id("other")))).toEqual([]);
  expect(strictMessages(comparison("===", id("x"), id("y")))).toEqual([]);
});

test("a union with exactly one of null and undefined is reported; with both or neither it is not", () => {
  for (const types of [union(stringType, nullType), union(stringType, undefinedType), union(nullType, stringType)]) {
    const { messages, visitors } = incomplete();
    visitors.TSUnionType(types);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("both `null` and `undefined`");
  }
  for (const types of [
    union(stringType, nullType, undefinedType),
    union(stringType, keyword("TSNumberKeyword")),
    union(nullType, undefinedType),
  ]) {
    const { messages, visitors } = incomplete();
    visitors.TSUnionType(types);
    expect(messages).toEqual([]);
  }
});

test("parenthesised union members still count as null and undefined", () => {
  const { messages, visitors } = incomplete();
  visitors.TSUnionType(union(stringType, paren(nullType), paren(undefinedType)));
  expect(messages).toEqual([]);
});

test("an optional property whose type carries neither null nor undefined is reported", () => {
  const bare: FakeNode = {
    type: "TSPropertySignature",
    value: undefined,
    optional: true,
    typeAnnotation: annotation(stringType),
  };
  const { messages, visitors } = incomplete();
  visitors.TSPropertySignature(bare);
  expect(messages).toHaveLength(1);
  expect(messages[0]).toContain("must include `null | undefined`");

  const withBoth: FakeNode = {
    type: "TSPropertySignature",
    value: undefined,
    optional: true,
    typeAnnotation: annotation(union(stringType, nullType, undefinedType)),
  };
  const second = incomplete();
  second.visitors.TSPropertySignature(withBoth);
  expect(second.messages).toEqual([]);

  const required: FakeNode = { ...bare, optional: false };
  const third = incomplete();
  third.visitors.TSPropertySignature(required);
  expect(third.messages).toEqual([]);
});

test("an optional property with one nullish spelling passes the optional check (the union check reports it)", () => {
  const prop: FakeNode = {
    type: "TSPropertySignature",
    value: undefined,
    optional: true,
    typeAnnotation: annotation(union(stringType, nullType)),
  };
  const { messages, visitors } = incomplete();
  visitors.TSPropertySignature(prop);
  expect(messages).toEqual([]);
  visitors.TSUnionType(union(stringType, nullType));
  expect(messages).toHaveLength(1);
});

test("every optional declaration form is checked: identifier, class field, tuple member, optional type", () => {
  const forms: readonly ((visit: ReturnType<typeof incomplete>["visitors"]) => void)[] = [
    (v) =>
      v.Identifier({
        type: "Identifier",
        value: undefined,
        name: "x",
        optional: true,
        typeAnnotation: annotation(stringType),
      }),
    (v) =>
      v.PropertyDefinition({
        type: "PropertyDefinition",
        value: undefined,
        optional: true,
        typeAnnotation: annotation(stringType),
      }),
    (v) =>
      v.TSNamedTupleMember({ type: "TSNamedTupleMember", value: undefined, optional: true, elementType: stringType }),
    (v) => v.TSOptionalType({ type: "TSOptionalType", value: undefined, typeAnnotation: stringType }),
  ];
  for (const form of forms) {
    const { messages, visitors } = incomplete();
    form(visitors);
    expect(messages).toHaveLength(1);
  }
  // An optional identifier with no annotation at all is not this rule's business.
  const { messages, visitors } = incomplete();
  visitors.Identifier({ type: "Identifier", value: undefined, name: "x", optional: true });
  visitors.Identifier({ type: "Identifier", value: undefined, name: "x" });
  expect(messages).toEqual([]);
});

interface ReExportVisitors {
  ImportDeclaration?: ((node: FakeNode) => void) | null | undefined;
  ExportAllDeclaration?: ((node: FakeNode) => void) | null | undefined;
  ExportNamedDeclaration?: ((node: FakeNode) => void) | null | undefined;
  Program?: ((node: FakeNode) => void) | null | undefined;
}

const exportFrom = (from: string): FakeNode => ({
  type: "ExportNamedDeclaration",
  value: undefined,
  source: literal(from),
});
const importOf = (...locals: readonly string[]): FakeNode => ({
  type: "ImportDeclaration",
  value: undefined,
  specifiers: locals.map((name) => ({ type: "ImportSpecifier", value: undefined, local: id(name) })),
});
const exportConst = (name: string, init: FakeNode): FakeNode => ({
  type: "ExportNamedDeclaration",
  value: undefined,
  declaration: {
    type: "VariableDeclaration",
    value: undefined,
    declarations: [{ type: "VariableDeclarator", value: undefined, id: id(name), init }],
  },
});
const member = (object: string, property: string): FakeNode => ({
  type: "MemberExpression",
  value: undefined,
  computed: false,
  object: id(object),
  property: id(property),
});

/** The visitors of `no-re-export` for `filename`, with fake package manifests, and the
 * messages they report into. */
function reExport(filename: string, manifests: Readonly<Record<string, unknown>>) {
  const messages: string[] = [];
  const visitors: ReExportVisitors = plugin.rules["no-re-export"].create({
    cwd: "/repo",
    filename,
    options: [{ manifests }],
    report: (problem) => {
      messages.push(problem.message);
    },
  });
  return { messages, visitors };
}

const MANIFESTS: Readonly<Record<string, unknown>> = {
  "packages/aula-core": {
    exports: {
      ".": "./src/index.ts",
      "./run": { types: "./src/run.ts", import: "./src/run.ts" },
      "./text": ["./src/text.ts"],
    },
  },
  "packages/example-kit": { exports: { ".": "./index.ts" } },
  projects: {},
  examples: { exports: { ".": "./index.ts" } },
  "examples/kit-logo/logo-kit": { exports: { ".": "./card.ts" } },
};

test("re-exports in the files a package's exports name are not reported, whatever the exports shape", () => {
  for (const file of [
    "/repo/packages/aula-core/src/index.ts",
    "/repo/packages/aula-core/src/run.ts",
    "/repo/packages/aula-core/src/text.ts",
    "/repo/packages/example-kit/index.ts",
  ]) {
    const { messages, visitors } = reExport(file, MANIFESTS);
    visitors.ExportNamedDeclaration?.(exportFrom("./x.ts"));
    visitors.ExportAllDeclaration?.({ type: "ExportAllDeclaration", value: undefined });
    expect(messages).toEqual([]);
  }
});

test("manim.ts, the module of the m namespace, is always a public entry", () => {
  const { messages, visitors } = reExport("/repo/packages/aula-core/src/manim.ts", MANIFESTS);
  visitors.ExportNamedDeclaration?.(exportFrom("./engine.ts"));
  expect(messages).toEqual([]);
});

test("the nearest package.json wins: a package nested in another is its own package", () => {
  const entry = reExport("/repo/examples/kit-logo/logo-kit/card.ts", MANIFESTS);
  entry.visitors.ExportNamedDeclaration?.(exportFrom("./x.ts"));
  expect(entry.messages).toEqual([]);
  const other = reExport("/repo/examples/kit-logo/logo-kit/other.ts", MANIFESTS);
  other.visitors.ExportNamedDeclaration?.(exportFrom("./x.ts"));
  expect(other.messages).toHaveLength(1);
});

test("a re-export in a file no exports entry names is reported, in every form", () => {
  const from = reExport("/repo/packages/aula-core/src/probe.ts", MANIFESTS);
  from.visitors.ExportNamedDeclaration?.(exportFrom("./x.ts"));
  expect(from.messages).toHaveLength(1);
  expect(from.messages[0]).toContain("Do not re-export");

  const all = reExport("/repo/projects/03-video/parts.ts", MANIFESTS);
  all.visitors.ExportAllDeclaration?.({ type: "ExportAllDeclaration", value: undefined });
  expect(all.messages).toHaveLength(1);

  // Re-exporting an imported binding, by name.
  const binding = reExport("/repo/packages/aula-core/src/probe.ts", MANIFESTS);
  binding.visitors.ImportDeclaration?.(importOf("x"));
  binding.visitors.ExportNamedDeclaration?.({
    type: "ExportNamedDeclaration",
    value: undefined,
    specifiers: [{ type: "ExportSpecifier", value: undefined, local: id("x") }],
  });
  expect(binding.messages).toHaveLength(1);
  // A locally defined name is not a re-export.
  binding.visitors.ExportNamedDeclaration?.({
    type: "ExportNamedDeclaration",
    value: undefined,
    specifiers: [{ type: "ExportSpecifier", value: undefined, local: id("mine") }],
  });
  expect(binding.messages).toHaveLength(1);
});

test("export const forwarding an imported binding or member is reported; other values are not", () => {
  const { messages, visitors } = reExport("/repo/projects/03-video/parts.ts", MANIFESTS);
  visitors.ImportDeclaration?.(importOf("kit"));
  visitors.ExportNamedDeclaration?.(exportConst("PIC", member("kit", "ASSET")));
  visitors.ExportNamedDeclaration?.(exportConst("ALIAS", id("kit")));
  expect(messages).toHaveLength(2);
  visitors.ExportNamedDeclaration?.(exportConst("OTHER", member("mine", "ASSET")));
  visitors.ExportNamedDeclaration?.(exportConst("MADE", { type: "CallExpression", value: undefined }));
  visitors.ExportNamedDeclaration?.(exportConst("PLAIN", literal("#fff")));
  expect(messages).toHaveLength(2);
});

test("a file that only forwards imports is reported as a barrel, and its re-export too", () => {
  const { messages, visitors } = reExport("/repo/packages/aula-core/src/probe.ts", MANIFESTS);
  const statement = exportFrom("./x.ts");
  visitors.Program?.({ type: "Program", value: undefined, body: [importOf("x"), statement] });
  visitors.ExportNamedDeclaration?.(statement);
  expect(messages).toHaveLength(2);
  expect(messages[0]).toContain("barrel");

  const withCode = reExport("/repo/packages/aula-core/src/probe.ts", MANIFESTS);
  withCode.visitors.Program?.({
    type: "Program",
    value: undefined,
    body: [importOf("x"), statement, { type: "FunctionDeclaration", value: undefined }],
  });
  expect(withCode.messages).toEqual([]);
});

const logical = (operator: string, left: FakeNode, right: FakeNode): FakeNode => ({
  type: "LogicalExpression",
  value: undefined,
  operator,
  left,
  right,
});

/** The messages `no-nullish-coalesce-noop` reports for `node`. */
function coalesceMessages(node: FakeNode): string[] {
  const messages: string[] = [];
  const visitors = plugin.rules["no-nullish-coalesce-noop"].create({
    cwd: "",
    filename: "x.ts",
    options: [],
    report: (problem) => {
      messages.push(problem.message);
    },
  });
  visitors.LogicalExpression(node);
  return messages;
}

test("coalescing to null or undefined is reported", () => {
  expect(coalesceMessages(logical("??", id("x"), literal(null)))).toHaveLength(1);
  expect(coalesceMessages(logical("??", id("x"), literal(null)))[0]).toContain("nullish coalescing");
  expect(coalesceMessages(logical("??", id("x"), id("undefined")))).toHaveLength(1);
  // The outer coalesce of a chain: `x ?? y ?? null` reports the `?? null`.
  expect(coalesceMessages(logical("??", logical("??", id("x"), id("y")), literal(null)))).toHaveLength(1);
});

test("coalescing to a real value, and the other logical operators, are not reported", () => {
  expect(coalesceMessages(logical("??", id("x"), literal(0)))).toEqual([]);
  expect(coalesceMessages(logical("??", id("x"), literal("")))).toEqual([]);
  expect(coalesceMessages(logical("??", id("x"), literal(false)))).toEqual([]);
  expect(coalesceMessages(logical("??", id("x"), id("fallback")))).toEqual([]);
  expect(coalesceMessages(logical("||", id("x"), literal(null)))).toEqual([]);
  expect(coalesceMessages(logical("&&", id("x"), id("undefined")))).toEqual([]);
});

test("an optional method signature is always reported; a required one is not", () => {
  const { messages, visitors } = incomplete();
  visitors.TSMethodSignature({ type: "TSMethodSignature", value: undefined, optional: true });
  expect(messages).toHaveLength(1);
  expect(messages[0]).toContain("function-valued property");
  visitors.TSMethodSignature({ type: "TSMethodSignature", value: undefined });
  expect(messages).toHaveLength(1);
});

/** The message of `aula/no-inline-iife`. */
const IIFE_MESSAGE = "do not inline an IIFE: declare a named helper function and call it";

/** A call whose callee is an inline function of type `calleeType`, under `parent`. */
function inlineCall(calleeType: string, parent: FakeNode | null | undefined): FakeNode {
  return { type: "CallExpression", value: undefined, callee: { type: calleeType }, parent };
}

/** The messages `no-inline-iife` reports for the call `node`. */
function iifeMessages(node: FakeNode): string[] {
  const messages: string[] = [];
  const visitors = plugin.rules["no-inline-iife"].create({
    cwd: "",
    filename: "x.ts",
    options: [],
    report: (problem) => {
      messages.push(problem.message);
    },
  });
  visitors.CallExpression(node);
  return messages;
}

test("an inline arrow IIFE is reported", () => {
  expect(iifeMessages(inlineCall("ArrowFunctionExpression", null))).toEqual([IIFE_MESSAGE]);
});

test("an inline function-expression IIFE is reported", () => {
  expect(iifeMessages(inlineCall("FunctionExpression", null))).toEqual([IIFE_MESSAGE]);
});

test("an inline IIFE with arguments is reported", () => {
  const node: FakeNode = {
    type: "CallExpression",
    value: undefined,
    callee: { type: "ArrowFunctionExpression" },
    arguments: [literal(1)],
    parent: null,
  };
  expect(iifeMessages(node)).toEqual([IIFE_MESSAGE]);
});

test("a call of a named function is not reported", () => {
  const node: FakeNode = { type: "CallExpression", value: undefined, callee: { type: "Identifier", name: "helper" } };
  expect(iifeMessages(node)).toEqual([]);
});

test("a member call is not reported", () => {
  const node: FakeNode = {
    type: "CallExpression",
    value: undefined,
    callee: { type: "MemberExpression", object: id("helpers"), property: id("run") },
  };
  expect(iifeMessages(node)).toEqual([]);
});

test("an inline IIFE in a JSX expression container is not reported", () => {
  const container: FakeNode = {
    type: "JSXExpressionContainer",
    value: undefined,
    parent: { type: "JSXElement", value: undefined },
  };
  expect(iifeMessages(inlineCall("ArrowFunctionExpression", container))).toEqual([]);
});

test("an inline IIFE under a JSX expression container is not reported", () => {
  const container: FakeNode = {
    type: "JSXExpressionContainer",
    value: undefined,
    parent: { type: "JSXElement", value: undefined },
  };
  const binary: FakeNode = { type: "BinaryExpression", value: undefined, parent: container };
  expect(iifeMessages(inlineCall("FunctionExpression", binary))).toEqual([]);
});
/** A fake `type <name> = ...` declaration; by default the one-to-one form `type <name> = Orig`. */
function alias(
  name: string,
  options: {
    generic?: boolean | null | undefined;
    parameterized?: boolean | null | undefined;
    qualified?: boolean | null | undefined;
    structured?: boolean | null | undefined;
  },
): FakeNode {
  return {
    type: "TSTypeAliasDeclaration",
    value: undefined,
    id: id(name),
    typeAnnotation: options.structured
      ? { type: "TSUnionType", value: undefined, types: [] }
      : {
          type: "TSTypeReference",
          value: undefined,
          typeName: options.qualified ? { type: "TSQualifiedName", value: undefined } : id("Orig"),
          ...(options.parameterized
            ? { typeArguments: { type: "TSTypeParameterInstantiation", value: undefined } }
            : {}),
        },
    ...(options.generic ? { typeParameters: { type: "TSTypeParameterDeclaration", value: undefined } } : {}),
  };
}

/** A fake `interface <name> extends Orig ...`; by default empty, extending only `Orig`. */
function iface(
  name: string,
  options: {
    generic?: boolean | null | undefined;
    genericHeritage?: boolean | null | undefined;
    members?: boolean | null | undefined;
    parents?: number | null | undefined;
  },
): FakeNode {
  const heritage = (parent: string): FakeNode => ({
    type: "TSInterfaceHeritage",
    value: undefined,
    expression: id(parent),
    ...(options.genericHeritage && parent === "Orig"
      ? { typeArguments: { type: "TSTypeParameterInstantiation", value: undefined } }
      : {}),
  });
  return {
    type: "TSInterfaceDeclaration",
    value: undefined,
    id: id(name),
    extends: ["Orig", "Other"].slice(0, options.parents ?? 1).map(heritage),
    body: {
      type: "TSInterfaceBody",
      value: undefined,
      body: options.members ? [{ type: "TSPropertySignature", value: undefined }] : [],
    },
    ...(options.generic ? { typeParameters: { type: "TSTypeParameterDeclaration", value: undefined } } : {}),
  };
}

/** A fake `export <declaration>`. */
const inlineExport = (declaration: FakeNode): FakeNode => ({
  type: "ExportNamedDeclaration",
  value: undefined,
  declaration,
  specifiers: [],
  source: null,
});

/** A fake `export { <local> as <exported> }`, with a `from` source when `source` is given. */
function exportList(local: string, exported: string, source: FakeNode | null | undefined): FakeNode {
  return {
    type: "ExportNamedDeclaration",
    value: undefined,
    specifiers: [{ type: "ExportSpecifier", value: undefined, local: id(local) }],
    source,
  };
}

const FILE = "/repo/packages/aula-core/src/engine.ts";

/** The problems `no-useless-type-alias` reports for the fake nodes `nodes` of `filename`. */
function aliasRun(filename: string, nodes: readonly FakeNode[]) {
  const reported: { name: string; message: string }[] = [];
  const visitors = plugin.rules["no-useless-type-alias"].create({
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
  visitors["Program:exit"]?.();
  return reported;
}

/** The names reported for one declaration node, in `filename` (the engine by default). */
function declared(node: FakeNode, filename: string) {
  return aliasRun(filename, [node]).map(({ name }) => name);
}

test("a one-to-one alias is reported, with the advice to use the original name", () => {
  const reported = aliasRun(FILE, [alias("Internal", {})]);
  expect(reported.map(({ name }) => name)).toEqual(["Internal"]);
  expect(reported[0]?.message).toBe("Avoid one-to-one type aliases. Use the original type name directly.");
});

test("an alias with type parameters, a parameterized target, a qualified name or another type is not", () => {
  expect(declared(alias("Generic", { generic: true }), FILE)).toEqual([]);
  expect(declared(alias("Parameterized", { parameterized: true }), FILE)).toEqual([]);
  expect(declared(alias("Qualified", { qualified: true }), FILE)).toEqual([]);
  expect(declared(alias("Structured", { structured: true }), FILE)).toEqual([]);
});

test("an exported alias is not reported, inline or by a list at the bottom, under its own or another name", () => {
  const inline = alias("Inline", {});
  expect(aliasRun(FILE, [inlineExport(inline), inline])).toEqual([]);
  const listed = alias("Listed", {});
  expect(aliasRun(FILE, [listed, exportList("Listed", "Listed", null)])).toEqual([]);
  const renamed = alias("Internal", {});
  expect(aliasRun(FILE, [renamed, exportList("Internal", "Public", null)])).toEqual([]);
});

test("a re-export from another module does not exempt a declaration of this file with the same name", () => {
  const local = alias("Shared", {});
  expect(aliasRun(FILE, [local, exportList("Shared", "Shared", id("elsewhere"))]).map(({ name }) => name)).toEqual([
    "Shared",
  ]);
});

test("an empty interface extending one plain name is reported; its forms with meaning are not", () => {
  expect(declared(iface("Empty", {}), FILE)).toEqual(["Empty"]);
  expect(aliasRun(FILE, [iface("Exported", {}), exportList("Exported", "Exported", null)])).toEqual([]);
  expect(declared(iface("WithMembers", { members: true }), FILE)).toEqual([]);
  expect(declared(iface("Generic", { generic: true }), FILE)).toEqual([]);
  expect(declared(iface("GenericHeritage", { genericHeritage: true }), FILE)).toEqual([]);
  expect(declared(iface("TwoParents", { parents: 2 }), FILE)).toEqual([]);
});

test("the index file of a package is not reported, and a fixture index file is", () => {
  expect(declared(alias("InIndex", {}), "/repo/packages/aula-core/src/index.ts")).toEqual([]);
  expect(declared(alias("InFixture", {}), "/repo/packages/aula-cli-src/src/fixtures/notes/index.ts")).toEqual([
    "InFixture",
  ]);
});

const INLINE_MESSAGE =
  "use a module-level import type instead of an inline import type member expression: import the type at the top and name it there";

/** The messages `aula/no-inline-import-type` reports for one `TSImportType` node shape. */
function inlineMessages(node: FakeNode): string[] {
  const messages: string[] = [];
  const visitors = plugin.rules["no-inline-import-type"].create({
    cwd: "",
    filename: "x.ts",
    options: [],
    report: (problem) => {
      messages.push(problem.message);
    },
  });
  visitors.TSImportType(node);
  return messages;
}

test("an inline import type with a qualifier is reported", () => {
  expect(inlineMessages({ type: "TSImportType", value: undefined, qualifier: id("T") })).toEqual([INLINE_MESSAGE]);
});

test("an inline import type with a qualified name is reported", () => {
  expect(
    inlineMessages({
      type: "TSImportType",
      value: undefined,
      qualifier: { type: "TSQualifiedName", value: undefined, left: id("T"), right: id("U") },
    }),
  ).toEqual([INLINE_MESSAGE]);
});

test("a bare import type, with a null qualifier, is not reported", () => {
  expect(inlineMessages({ type: "TSImportType", value: undefined, qualifier: null })).toEqual([]);
});

test("an import type with no qualifier is not reported", () => {
  expect(inlineMessages({ type: "TSImportType", value: undefined })).toEqual([]);
});

/** A fake node of `type` with `extra`, for the `no-default-parameters` tests below. */
const fake = (type: string, extra: Partial<FakeNode>): FakeNode => ({ type, value: undefined, ...extra });
const defaultedParam = (name: string): FakeNode => fake("AssignmentPattern", { left: id(name), right: literal(1) });

/** The visitors of `no-default-parameters` and the messages they report into, for a file of a
 * fake tree rooted at `cwd`. */
function defaults(cwd: string, filename: string) {
  const messages: string[] = [];
  const visitors = plugin.rules["no-default-parameters"].create({
    cwd,
    filename,
    options: [],
    report: (problem) => {
      messages.push(problem.message);
    },
  });
  const run = (program: readonly FakeNode[], functions: readonly FakeNode[]): string[] => {
    visitors.Program(fake("Program", { body: program }));
    for (const fn of functions) {
      if (fn.type === "FunctionDeclaration") visitors.FunctionDeclaration(fn);
      if (fn.type === "ArrowFunctionExpression") visitors.ArrowFunctionExpression(fn);
      if (fn.type === "FunctionExpression") visitors.FunctionExpression(fn);
    }
    return messages;
  };
  return { messages, run };
}

/** A fake tree whose `m` surface (its `manim.ts`) re-exports `names` from `engine.ts`. */
async function manimTree(names: string) {
  const folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-lint-surface-"));
  const src = path.join(folder.path, "packages/aula-core/src");
  await fs.mkdir(src, { recursive: true });
  await fs.writeFile(path.join(src, "manim.ts"), `export { ${names} } from "./engine.ts";\n`);
  await fs.writeFile(path.join(src, "engine.ts"), "export {};\n");
  return folder;
}

const engineFile = (cwd: string): string => path.join(cwd, "packages/aula-core/src/engine.ts");

test("the exported functions of the `m` surface keep their defaults; a private helper and a non-surface export do not", async () => {
  await using folder = await manimTree("Circle");
  const cwd = folder.path;
  const circle = fake("FunctionDeclaration", { id: id("Circle"), params: [defaultedParam("radius")] });
  const circleExport = fake("ExportNamedDeclaration", { declaration: circle });
  circle.parent = circleExport;
  const helper = fake("FunctionDeclaration", { id: id("helper"), params: [defaultedParam("x")] });
  const other = fake("FunctionDeclaration", { id: id("other"), params: [defaultedParam("y")] });
  const otherExport = fake("ExportNamedDeclaration", { declaration: other });
  other.parent = otherExport;
  const program = [circleExport, helper, otherExport];
  expect(defaults(cwd, engineFile(cwd)).run(program, [circle])).toEqual([]);
  expect(defaults(cwd, engineFile(cwd)).run(program, [helper])).toHaveLength(1);
  expect(defaults(cwd, engineFile(cwd)).run(program, [other])).toHaveLength(1);
});

test("an exported function of a file outside the `m` surface is reported", async () => {
  await using folder = await manimTree("Circle");
  const cwd = folder.path;
  const fn = fake("FunctionDeclaration", { id: id("host"), params: [defaultedParam("root")] });
  const declaration = fake("ExportNamedDeclaration", { declaration: fn });
  fn.parent = declaration;
  const filename = path.join(cwd, "packages/aula-video/src/node.ts");
  expect(defaults(cwd, filename).run([declaration], [fn])).toHaveLength(1);
});

test("the constructor and public methods of an exported class of the surface keep their defaults; a private method does not", async () => {
  await using folder = await manimTree("Circle");
  const cwd = folder.path;
  const classNode = fake("ClassDeclaration", { id: id("Circle") });
  const classBody = fake("ClassBody", {});
  classBody.parent = classNode;
  const classMember = (key: string, kind: string, accessibility: string | null | undefined): FakeNode => {
    const fn = fake("FunctionExpression", { params: [defaultedParam("a")] });
    const holder = fake("MethodDefinition", { key: id(key), kind, accessibility });
    fn.parent = holder;
    holder.parent = classBody;
    return fn;
  };
  const ctor = classMember("constructor", "constructor", null);
  const shift = classMember("shift", "method", null);
  const hidden = classMember("hidden", "method", "private");
  const declaration = fake("ExportNamedDeclaration", { declaration: classNode });
  classNode.parent = declaration;
  const program = [declaration];
  expect(defaults(cwd, engineFile(cwd)).run(program, [ctor, shift])).toEqual([]);
  expect(defaults(cwd, engineFile(cwd)).run(program, [hidden])).toHaveLength(1);
});

test("a class exported under another name of the surface keeps its methods' defaults", async () => {
  await using folder = await manimTree("Public");
  const cwd = folder.path;
  const classNode = fake("ClassDeclaration", { id: id("Internal") });
  const classBody = fake("ClassBody", {});
  classBody.parent = classNode;
  const fn = fake("FunctionExpression", { params: [defaultedParam("a")] });
  const holder = fake("MethodDefinition", { key: id("shift"), kind: "method" });
  fn.parent = holder;
  holder.parent = classBody;
  const listing = fake("ExportNamedDeclaration", {
    specifiers: [fake("ExportSpecifier", { local: id("Internal"), exported: id("Public") })],
  });
  expect(defaults(cwd, engineFile(cwd)).run([listing], [fn])).toEqual([]);
});

test("an arrow assigned to an exported const of the surface keeps its default; a private arrow does not", async () => {
  await using folder = await manimTree("make");
  const cwd = folder.path;
  const arrow = fake("ArrowFunctionExpression", { params: [defaultedParam("a")] });
  const declarator = fake("VariableDeclarator", { id: id("make"), init: arrow });
  arrow.parent = declarator;
  const declaration = fake("VariableDeclaration", { declarations: [declarator] });
  declarator.parent = declaration;
  const exportedDeclaration = fake("ExportNamedDeclaration", { declaration });
  declaration.parent = exportedDeclaration;
  const privateArrow = fake("ArrowFunctionExpression", { params: [defaultedParam("b")] });
  const privateDeclarator = fake("VariableDeclarator", { id: id("local"), init: privateArrow });
  privateArrow.parent = privateDeclarator;
  privateDeclarator.parent = fake("VariableDeclaration", { declarations: [privateDeclarator] });
  expect(defaults(cwd, engineFile(cwd)).run([exportedDeclaration], [arrow])).toEqual([]);
  expect(defaults(cwd, engineFile(cwd)).run([exportedDeclaration], [privateArrow])).toHaveLength(1);
});

test("a static assigned to an exported binding of the surface, and the callable of an `Object.assign` const of the surface, keep their defaults", async () => {
  await using folder = await manimTree("ManimColor, RGBA");
  const cwd = folder.path;
  const statik = fake("ArrowFunctionExpression", { params: [defaultedParam("alpha")] });
  const left = fake("MemberExpression", { object: id("ManimColor"), property: id("fromRgb") });
  const assignment = fake("BinaryExpression", { left });
  statik.parent = assignment;
  left.parent = assignment;
  const callable = fake("ArrowFunctionExpression", { params: [defaultedParam("alpha")] });
  const callee = fake("MemberExpression", { object: id("Object"), property: id("assign") });
  const call = fake("CallExpression", { callee, arguments: [callable] });
  callable.parent = call;
  callee.parent = call;
  const declarator = fake("VariableDeclarator", { id: id("RGBA"), init: call });
  call.parent = declarator;
  const declaration = fake("VariableDeclaration", { declarations: [declarator] });
  declarator.parent = declaration;
  const exportedDeclaration = fake("ExportNamedDeclaration", { declaration });
  declarator.parent = declaration;
  const manimColor = fake("FunctionDeclaration", { id: id("ManimColor"), params: [] });
  const manimColorExport = fake("ExportNamedDeclaration", { declaration: manimColor });
  manimColor.parent = manimColorExport;
  const program = [exportedDeclaration, manimColorExport];
  expect(defaults(cwd, engineFile(cwd)).run(program, [statik, callable])).toEqual([]);
});

test("a direct default is reported outside the surface, and a function without one is not", async () => {
  await using folder = await manimTree("Circle");
  const cwd = folder.path;
  const fn = fake("FunctionDeclaration", { id: id("f"), params: [defaultedParam("a"), id("b")] });
  const plain = fake("FunctionDeclaration", { id: id("g"), params: [id("a")] });
  const filename = path.join(cwd, "packages/aula-video/src/node.ts");
  expect(defaults(cwd, filename).run([], [fn, plain])).toHaveLength(1);
});

/** Writes one file of a fake tree rooted at `cwd`. */
async function treeFile(cwd: string, relative: string, text: string): Promise<void> {
  const file = path.join(cwd, relative);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, text);
}

/** An exported function declaration named `name`, with one defaulted parameter, and its export. */
function exportedDefaulted(name: string): { fn: FakeNode; declaration: FakeNode } {
  const fn = fake("FunctionDeclaration", { id: id(name), params: [defaultedParam("a")] });
  const declaration = fake("ExportNamedDeclaration", { declaration: fn });
  fn.parent = declaration;
  return { fn, declaration };
}

test("a published shim re-exporting a private package's name keeps that function's default; what the shim does not re-export, and private helpers, do not", async () => {
  const folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-lint-public-"));
  const cwd = folder.path;
  await treeFile(cwd, "packages/aula-core/src/manim.ts", "export {};\n");
  await treeFile(cwd, "packages/aula-core/src/engine.ts", "export {};\n");
  await treeFile(cwd, "packages/aula-core/src/run.ts", "export {};\n");
  await treeFile(
    cwd,
    "packages/aula-core/src/index.ts",
    'export { paragraph } from "./engine.ts";\nexport { checkChapter } from "./run.ts";\n',
  );
  await treeFile(
    cwd,
    "packages/aula-core/package.json",
    JSON.stringify({ name: "@beff/aula-core", private: true, exports: { ".": "./src/index.ts" } }),
  );
  await treeFile(cwd, "packages/aula/src/index.ts", 'export { paragraph } from "@beff/aula-core";\nexport {};\n');
  await treeFile(
    cwd,
    "packages/aula/package.json",
    JSON.stringify({ name: "@beff/aula", exports: { ".": "./src/index.ts" } }),
  );
  const paragraph = exportedDefaulted("paragraph");
  const helper = fake("FunctionDeclaration", { id: id("helper"), params: [defaultedParam("x")] });
  expect(defaults(cwd, engineFile(cwd)).run([paragraph.declaration, helper], [paragraph.fn])).toEqual([]);
  expect(defaults(cwd, engineFile(cwd)).run([paragraph.declaration, helper], [helper])).toHaveLength(1);
  const checkChapter = exportedDefaulted("checkChapter");
  const runFile = path.join(cwd, "packages/aula-core/src/run.ts");
  expect(defaults(cwd, runFile).run([checkChapter.declaration], [checkChapter.fn])).toHaveLength(1);
  // A locally exported function of the entry file itself is public; its private helper is not.
  const localEntry = exportedDefaulted("localEntry");
  const localHelper = fake("FunctionDeclaration", { id: id("localHelper"), params: [defaultedParam("y")] });
  const indexFile = path.join(cwd, "packages/aula/src/index.ts");
  expect(defaults(cwd, indexFile).run([localEntry.declaration, localHelper], [localEntry.fn])).toEqual([]);
  expect(defaults(cwd, indexFile).run([localEntry.declaration, localHelper], [localHelper])).toHaveLength(1);
});

test("a published package's relative entry keeps the defaults of the names it re-exports, and only those", async () => {
  const folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-lint-public-"));
  const cwd = folder.path;
  await treeFile(cwd, "packages/aula-core/src/manim.ts", "export {};\n");
  await treeFile(cwd, "packages/method/src/index.ts", 'export { method } from "./base.ts";\n');
  await treeFile(cwd, "packages/method/src/base.ts", "export {};\n");
  await treeFile(
    cwd,
    "packages/method/package.json",
    JSON.stringify({ name: "@beff/aula-method", exports: { ".": "./src/index.ts" } }),
  );
  const method = exportedDefaulted("method");
  const extra = exportedDefaulted("extra");
  const baseFile = path.join(cwd, "packages/method/src/base.ts");
  expect(defaults(cwd, baseFile).run([method.declaration, extra.declaration], [method.fn])).toEqual([]);
  expect(defaults(cwd, baseFile).run([method.declaration, extra.declaration], [extra.fn])).toHaveLength(1);
});

test("the `bin` entry of a published CLI package is derived from its source package, and a missing entry grants no exemption", async () => {
  const folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-lint-public-"));
  const cwd = folder.path;
  await treeFile(cwd, "packages/aula-core/src/manim.ts", "export {};\n");
  await treeFile(cwd, "packages/aula-cli-src/src/cli.ts", 'export { run } from "./commands.ts";\n');
  await treeFile(cwd, "packages/aula-cli-src/src/commands.ts", "export {};\n");
  await treeFile(
    cwd,
    "packages/aula-cli/package.json",
    JSON.stringify({ name: "@beff/aula-cli", bin: { aula: "dist/src/cli.js" } }),
  );
  await treeFile(cwd, "packages/broken/src/other.ts", "export {};\n");
  await treeFile(
    cwd,
    "packages/broken/package.json",
    JSON.stringify({ name: "@beff/broken", exports: { ".": "./src/missing.ts" } }),
  );
  const run = exportedDefaulted("run");
  const commandsFile = path.join(cwd, "packages/aula-cli-src/src/commands.ts");
  expect(defaults(cwd, commandsFile).run([run.declaration], [run.fn])).toEqual([]);
  const other = exportedDefaulted("other");
  const otherFile = path.join(cwd, "packages/broken/src/other.ts");
  expect(defaults(cwd, otherFile).run([other.declaration], [other.fn])).toHaveLength(1);
});

test("an optional (?) parameter with no initializer is not reported, on or off the public surface", async () => {
  await using folder = await manimTree("Circle");
  const cwd = folder.path;
  const circle = fake("FunctionDeclaration", {
    id: id("Circle"),
    params: [fake("Identifier", { name: "opts", optional: true })],
  });
  const circleExport = fake("ExportNamedDeclaration", { declaration: circle });
  circle.parent = circleExport;
  const helper = fake("FunctionDeclaration", {
    id: id("helper"),
    params: [fake("Identifier", { name: "opts", optional: true })],
  });
  expect(defaults(cwd, engineFile(cwd)).run([circleExport, helper], [circle])).toEqual([]);
  expect(defaults(cwd, engineFile(cwd)).run([circleExport, helper], [helper])).toEqual([]);
  const internalFile = path.join(cwd, "packages/aula-video/src/node.ts");
  expect(defaults(cwd, internalFile).run([circleExport, helper], [circle])).toEqual([]);
});

test("an optional (?) parameter with an initializer keeps its default on the public surface and is reported off it", async () => {
  await using folder = await manimTree("Circle");
  const cwd = folder.path;
  const optionalDefault = (name: string): FakeNode =>
    fake("AssignmentPattern", { left: fake("Identifier", { name, optional: true }), right: literal(1) });
  const circle = fake("FunctionDeclaration", { id: id("Circle"), params: [optionalDefault("radius")] });
  const circleExport = fake("ExportNamedDeclaration", { declaration: circle });
  circle.parent = circleExport;
  const helper = fake("FunctionDeclaration", { id: id("helper"), params: [optionalDefault("x")] });
  expect(defaults(cwd, engineFile(cwd)).run([circleExport, helper], [circle])).toEqual([]);
  expect(defaults(cwd, engineFile(cwd)).run([circleExport, helper], [helper])).toHaveLength(1);
});

test("a default nested in a destructured parameter is reported only for a React component's props, as in q's rule", async () => {
  await using folder = await manimTree("Circle");
  const cwd = folder.path;
  const nested = fake("ObjectPattern", {
    properties: [fake("Property", { value: fake("AssignmentPattern", { left: id("size"), right: literal(1) }) })],
  });
  const component = fake("FunctionDeclaration", { id: id("Widget"), params: [nested] });
  const lower = fake("FunctionDeclaration", { id: id("widget"), params: [nested] });
  const tsx = path.join(cwd, "packages/aula-app/src/pages/widget.tsx");
  const ts = path.join(cwd, "packages/aula-app/src/widget.ts");
  expect(defaults(cwd, tsx).run([], [component])).toHaveLength(1);
  expect(defaults(cwd, tsx).run([], [lower])).toEqual([]);
  expect(defaults(cwd, ts).run([], [component])).toEqual([]);
});
