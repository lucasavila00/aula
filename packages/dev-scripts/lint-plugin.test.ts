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
function inlineCall(calleeType: string, parent: FakeNode | null | undefined = null): FakeNode {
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
  expect(iifeMessages(inlineCall("ArrowFunctionExpression"))).toEqual([IIFE_MESSAGE]);
});

test("an inline function-expression IIFE is reported", () => {
  expect(iifeMessages(inlineCall("FunctionExpression"))).toEqual([IIFE_MESSAGE]);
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
  } = {},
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
  } = {},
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
function exportList(local: string, exported: string = local, source: FakeNode | null | undefined = null): FakeNode {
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
function declared(node: FakeNode, filename: string = FILE) {
  return aliasRun(filename, [node]).map(({ name }) => name);
}

test("a one-to-one alias is reported, with the advice to use the original name", () => {
  const reported = aliasRun(FILE, [alias("Internal")]);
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
  expect(aliasRun(FILE, [inlineExport(inline), inline])).toEqual([]);
  const listed = alias("Listed");
  expect(aliasRun(FILE, [listed, exportList("Listed")])).toEqual([]);
  const renamed = alias("Internal");
  expect(aliasRun(FILE, [renamed, exportList("Internal", "Public")])).toEqual([]);
});

test("a re-export from another module does not exempt a declaration of this file with the same name", () => {
  const local = alias("Shared");
  expect(aliasRun(FILE, [local, exportList("Shared", "Shared", id("elsewhere"))]).map(({ name }) => name)).toEqual([
    "Shared",
  ]);
});

test("an empty interface extending one plain name is reported; its forms with meaning are not", () => {
  expect(declared(iface("Empty"))).toEqual(["Empty"]);
  expect(aliasRun(FILE, [iface("Exported"), exportList("Exported")])).toEqual([]);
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
