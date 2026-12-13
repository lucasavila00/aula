// The two nullish rules of `./lint-plugin.ts` (#1466): strict comparisons to `null` or
// `undefined` are reported (the loose `== null` / `!= null` match both), and a nullish type
// must carry both spellings: a union with exactly one of them, and an optional declaration
// whose type carries neither, are reported; an optional method signature always is. The
// `no-useless-object` rule (#1470): an object literal that only copies same-named fields from
// one object, or copies them again after spreading that object, is reported. The visitors
// get plain fake nodes in the shapes oxlint hands them.
//
// The `aula/no-inline-iife` rule: a call whose callee is an inline arrow or function expression
// is reported, except inside a JSX expression container.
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
