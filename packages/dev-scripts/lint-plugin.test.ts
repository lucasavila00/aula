// The nullish rules of `./lint-plugin.ts` (#1466, #1471): strict comparisons to `null` or
// `undefined` are reported (the loose `== null` / `!= null` match both), a nullish type
// must carry both spellings (a union with exactly one of them, and an optional declaration
// whose type carries neither, are reported; an optional method signature always is), and
// coalescing to `null` or `undefined` is reported, because it changes nothing. The
// `no-useless-object` rule (#1470): an object literal that only copies same-named fields from
// one object, or copies them again after spreading that object, is reported. The visitors
// get plain fake nodes in the shapes oxlint hands them.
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
  properties?: readonly FakeNode[] | null | undefined;
  key?: FakeNode | null | undefined;
  kind?: string | null | undefined;
  method?: boolean | null | undefined;
  computed?: boolean | null | undefined;
  shorthand?: boolean | null | undefined;
  object?: FakeNode | null | undefined;
  property?: FakeNode | null | undefined;
  argument?: FakeNode | null | undefined;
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
  body?: FakeNode | readonly FakeNode[] | null | undefined;
  declaration?: FakeNode | null | undefined;
  expression?: FakeNode | null | undefined;
  extends?: readonly FakeNode[] | null | undefined;
  id?: FakeNode | null | undefined;
  local?: FakeNode | null | undefined;
  source?: FakeNode | null | undefined;
  specifiers?: readonly FakeNode[] | null | undefined;
  typeArguments?: FakeNode | null | undefined;
  typeName?: FakeNode | null | undefined;
  typeParameters?: FakeNode | null | undefined;
  params?: readonly FakeNode[] | null | undefined;
  init?: FakeNode | null | undefined;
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

const member = (source: string, name: string): FakeNode => ({
  type: "MemberExpression",
  value: undefined,
  computed: false,
  object: id(source),
  property: id(name),
});
const projection = (key: string, source: string): FakeNode => ({
  type: "Property",
  value: member(source, key),
  kind: "init",
  key: id(key),
  computed: false,
  shorthand: false,
  method: false,
});
const spreadOf = (name: string): FakeNode => ({ type: "SpreadElement", value: undefined, argument: id(name) });
const objectOf = (...properties: readonly FakeNode[]): FakeNode => ({
  type: "ObjectExpression",
  value: undefined,
  properties,
});

/** The messages `no-useless-object` reports for `node`. */
function uselessMessages(node: FakeNode): string[] {
  const messages: string[] = [];
  const visitors = plugin.rules["no-useless-object"].create({
    cwd: "",
    filename: "x.ts",
    options: [],
    report: (problem) => {
      messages.push(problem.message);
    },
  });
  visitors.ObjectExpression(node);
  return messages;
}

test("an object that only copies same-named fields from one object is reported", () => {
  expect(uselessMessages(objectOf(projection("a", "src")))).toHaveLength(1);
  expect(uselessMessages(objectOf(projection("a", "src"), projection("b", "src")))[0]).toContain(
    "useless object projections",
  );
  // A string-literal key with the same name counts too (`{ "a": src.a }`).
  expect(uselessMessages(objectOf({ ...projection("a", "src"), key: literal("a") }))).toHaveLength(1);
});

test("a field copied again after spreading its own source is reported; a spread alone is not", () => {
  expect(uselessMessages(objectOf(spreadOf("src"), projection("a", "src"), projection("b", "src")))).toHaveLength(1);
  expect(
    uselessMessages(objectOf(spreadOf("src"), projection("a", "src"), spreadOf("other"), projection("b", "other"))),
  ).toHaveLength(1);
  expect(uselessMessages(objectOf(spreadOf("src")))).toEqual([]);
  expect(uselessMessages(objectOf(spreadOf("src"), spreadOf("other")))).toEqual([]);
});

test("projections from different sources, before any spread, or from a non-identifier spread are not reported", () => {
  expect(uselessMessages(objectOf(projection("a", "src"), projection("b", "other")))).toEqual([]);
  expect(uselessMessages(objectOf(projection("a", "src"), spreadOf("src")))).toEqual([]);
  expect(uselessMessages(objectOf(spreadOf("src"), projection("a", "other")))).toEqual([]);
  expect(uselessMessages(objectOf(projection("a", "src"), spreadOf("other"), projection("b", "other")))).toEqual([]);
  const fromMember: FakeNode = { type: "SpreadElement", value: undefined, argument: member("ns", "src") };
  expect(uselessMessages(objectOf(fromMember, projection("a", "src")))).toEqual([]);
});

test("an object with a field that is not an identity projection is not reported", () => {
  expect(uselessMessages(objectOf())).toEqual([]);
  // A different field name, a literal value, and a nested member are not identity projections.
  expect(
    uselessMessages(
      objectOf(projection("a", "src"), { type: "Property", value: literal(1), kind: "init", key: id("b") }),
    ),
  ).toEqual([]);
  expect(
    uselessMessages({
      type: "ObjectExpression",
      value: undefined,
      properties: [{ ...projection("a", "src"), value: member("src", "b") }],
    }),
  ).toEqual([]);
  const nested: FakeNode = {
    type: "Property",
    value: {
      type: "MemberExpression",
      value: undefined,
      computed: false,
      object: member("src", "ns"),
      property: id("a"),
    },
    kind: "init",
    key: id("a"),
    computed: false,
    shorthand: false,
    method: false,
  };
  expect(uselessMessages(objectOf(nested))).toEqual([]);
  // Shorthand, computed, method and accessor properties are not identity projections either.
  expect(uselessMessages(objectOf({ ...projection("a", "src"), shorthand: true, value: id("a") }))).toEqual([]);
  expect(uselessMessages(objectOf({ ...projection("a", "src"), computed: true }))).toEqual([]);
  expect(uselessMessages(objectOf({ ...projection("a", "src"), method: true }))).toEqual([]);
  expect(uselessMessages(objectOf({ ...projection("a", "src"), kind: "get" }))).toEqual([]);
  const computedMember: FakeNode = {
    type: "Property",
    value: { type: "MemberExpression", value: undefined, computed: true, object: id("src"), property: literal("a") },
    kind: "init",
    key: id("a"),
    computed: false,
    shorthand: false,
    method: false,
  };
  expect(uselessMessages(objectOf(computedMember))).toEqual([]);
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

const patternProp = (key: string, local: string): FakeNode => ({
  type: "Property",
  value: id(local),
  kind: "init",
  key: id(key),
  computed: false,
  shorthand: false,
  method: false,
});
const shorthandProp = (name: string): FakeNode => ({
  type: "Property",
  value: id(name),
  kind: "init",
  key: id(name),
  computed: false,
  shorthand: true,
  method: false,
});
const patternOf = (...properties: readonly FakeNode[]): FakeNode => ({
  type: "ObjectPattern",
  value: undefined,
  properties,
});
const declaredBinding = (binding: FakeNode, init: FakeNode): FakeNode => ({
  type: "VariableDeclarator",
  value: undefined,
  id: binding,
  init,
});
const returnOf = (candidate: FakeNode): FakeNode => ({
  type: "ReturnStatement",
  value: undefined,
  argument: candidate,
});
const useOf = (name: string): FakeNode => ({
  type: "ExpressionStatement",
  value: undefined,
  expression: {
    type: "CallExpression",
    value: undefined,
    callee: { type: "Identifier", name: "use" },
    arguments: [id(name)],
  },
});

/** The messages `no-useless-object` reports for `candidate` inside a fake function whose
 * parameters are `params` and whose body statements are `statements` (before the return). */
function rebuildMessages(
  candidate: FakeNode,
  statements: readonly FakeNode[],
  params: readonly FakeNode[] = [],
): string[] {
  const block: FakeNode = { type: "BlockStatement", value: undefined, body: [...statements, returnOf(candidate)] };
  const fn: FakeNode = { type: "FunctionDeclaration", value: undefined, params, body: block };
  block.parent = fn;
  candidate.parent = block;
  return uselessMessages(candidate);
}

test("a full shorthand rebuild from one destructuring is reported", () => {
  const candidate = objectOf(shorthandProp("a"), shorthandProp("b"));
  const messages = rebuildMessages(candidate, [
    declaredBinding(patternOf(patternProp("a", "a"), patternProp("b", "b")), id("src")),
  ]);
  expect(messages).toHaveLength(1);
  expect(messages[0]).toContain("useless object projections");
});

test("a renamed destructuring rebuild is reported; a renamed-field shorthand is not", () => {
  const renamed = objectOf(patternProp("a", "x"), patternProp("b", "y"));
  expect(
    rebuildMessages(renamed, [declaredBinding(patternOf(patternProp("a", "x"), patternProp("b", "y")), id("src"))]),
  ).toHaveLength(1);
  const renamedField = objectOf(shorthandProp("x"));
  expect(rebuildMessages(renamedField, [declaredBinding(patternOf(patternProp("a", "x")), id("src"))])).toEqual([]);
});

test("an aliased field rebuild is reported, plain and renamed", () => {
  expect(rebuildMessages(objectOf(shorthandProp("a")), [declaredBinding(id("a"), member("src", "a"))])).toHaveLength(1);
  expect(rebuildMessages(objectOf(patternProp("a", "x")), [declaredBinding(id("x"), member("src", "a"))])).toHaveLength(
    1,
  );
  const nested = declaredBinding(id("a"), {
    type: "MemberExpression",
    value: undefined,
    computed: false,
    object: member("src", "ns"),
    property: id("a"),
  });
  expect(rebuildMessages(objectOf(shorthandProp("a")), [nested])).toEqual([]);
});

test("a spread then destructured-rebuild is reported once", () => {
  const candidate = objectOf(spreadOf("src"), shorthandProp("a"));
  expect(rebuildMessages(candidate, [declaredBinding(patternOf(patternProp("a", "a")), id("src"))])).toHaveLength(1);
});

test("a destructured-parameter rebuild is reported", () => {
  const candidate = objectOf(shorthandProp("a"), shorthandProp("b"));
  expect(rebuildMessages(candidate, [], [patternOf(patternProp("a", "a"), patternProp("b", "b"))])).toHaveLength(1);
});

test("a subset shorthand rebuild from one source is reported (the pick decision)", () => {
  const candidate = objectOf(shorthandProp("a"));
  expect(rebuildMessages(candidate, [declaredBinding(patternOf(patternProp("a", "a")), id("src"))])).toHaveLength(1);
});

test("a many-field destructure rebuild is reported (the parity pattern)", () => {
  const names = Array.from({ length: 42 }, (_, i) => `rate${String(i)}`);
  const candidate = objectOf(...names.map((name) => shorthandProp(name)));
  const messages = rebuildMessages(candidate, [
    declaredBinding(patternOf(...names.map((name) => patternProp(name, name))), id("m")),
  ]);
  expect(messages).toHaveLength(1);
});

test("a binding used elsewhere in the scope is not reported, before or after the literal", () => {
  const beforeUse = objectOf(shorthandProp("a"), shorthandProp("b"));
  expect(
    rebuildMessages(beforeUse, [
      declaredBinding(patternOf(patternProp("a", "a"), patternProp("b", "b")), id("src")),
      useOf("a"),
    ]),
  ).toEqual([]);
  const paramUse = objectOf(shorthandProp("a"));
  expect(rebuildMessages(paramUse, [useOf("a")], [patternOf(patternProp("a", "a"))])).toEqual([]);
  const afterUse = objectOf(shorthandProp("a"));
  const block: FakeNode = {
    type: "BlockStatement",
    value: undefined,
    body: [declaredBinding(patternOf(patternProp("a", "a")), id("src")), returnOf(afterUse), useOf("a")],
  };
  const fn: FakeNode = { type: "FunctionDeclaration", value: undefined, params: [], body: block };
  block.parent = fn;
  afterUse.parent = block;
  expect(uselessMessages(afterUse)).toEqual([]);
});

test("a rebuild beside a transformed or computed field is not reported", () => {
  const transformed = objectOf(shorthandProp("a"), {
    type: "Property",
    value: { type: "CallExpression", value: undefined, callee: { type: "Identifier", name: "compute" }, arguments: [] },
    kind: "init",
    key: id("b"),
    computed: false,
    shorthand: false,
    method: false,
  });
  expect(rebuildMessages(transformed, [declaredBinding(patternOf(patternProp("a", "a")), id("src"))])).toEqual([]);
  const computed = objectOf(shorthandProp("a"), {
    type: "Property",
    value: id("v"),
    kind: "init",
    key: id("k"),
    computed: true,
    shorthand: false,
    method: false,
  });
  expect(rebuildMessages(computed, [declaredBinding(patternOf(patternProp("a", "a")), id("src"))])).toEqual([]);
});

test("a rebuild mixing two sources, or rebuilt after its binding, is not reported", () => {
  const mixed = objectOf(shorthandProp("a"), shorthandProp("b"));
  expect(
    rebuildMessages(mixed, [
      declaredBinding(patternOf(patternProp("a", "a")), id("src")),
      declaredBinding(patternOf(patternProp("b", "b")), id("other")),
    ]),
  ).toEqual([]);
  const late = objectOf(shorthandProp("a"));
  const block: FakeNode = {
    type: "BlockStatement",
    value: undefined,
    body: [returnOf(late), declaredBinding(patternOf(patternProp("a", "a")), id("src"))],
  };
  const fn: FakeNode = { type: "FunctionDeclaration", value: undefined, params: [], body: block };
  block.parent = fn;
  late.parent = block;
  expect(uselessMessages(late)).toEqual([]);
});

test("a rest-omission shape is not reported", () => {
  const candidate = objectOf(spreadOf("rest"));
  const restPattern = patternOf(patternProp("drop", "drop"), {
    type: "RestElement",
    value: undefined,
    argument: id("rest"),
  });
  expect(rebuildMessages(candidate, [declaredBinding(restPattern, id("src"))])).toEqual([]);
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
