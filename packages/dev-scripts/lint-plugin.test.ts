// The unit tests of the `aula/no-inline-iife` rule of lint-plugin.ts: the rule is called with
// plain fake AST nodes (no parser, no mocks), and the messages it reports are checked. An inline
// IIFE is a call whose callee is an arrow or function expression; one inside a JSX expression
// container is not reported.

import { expect, test } from "vitest";

import plugin from "./lint-plugin.ts";

/** A node of the fake AST: only the fields the rule reads. */
interface FakeNode {
  type: string;
  name?: string;
  parent?: FakeNode | null;
  callee?: { type: string; name?: string; object?: FakeNode; property?: FakeNode };
  arguments?: readonly FakeNode[];
}

/** The message of `aula/no-inline-iife`. */
const MESSAGE = "do not inline an IIFE: declare a named helper function and call it";

/** A call whose callee is an inline function of type `calleeType`, under `parent`. */
function inlineCall(calleeType: string, parent: FakeNode | null = null): FakeNode {
  return { type: "CallExpression", callee: { type: calleeType }, parent };
}

/** The messages the rule reports for the call `node`. */
function reports(node: FakeNode): readonly string[] {
  const messages: string[] = [];
  const visitor = plugin.rules["no-inline-iife"].create({
    cwd: "/repo",
    filename: "/repo/src/example.ts",
    options: [],
    report: (problem) => {
      messages.push(problem.message);
    },
  });
  visitor.CallExpression(node);
  return messages;
}

test("an inline arrow IIFE is reported", () => {
  expect(reports(inlineCall("ArrowFunctionExpression"))).toEqual([MESSAGE]);
});

test("an inline function-expression IIFE is reported", () => {
  expect(reports(inlineCall("FunctionExpression"))).toEqual([MESSAGE]);
});

test("an inline IIFE with arguments is reported", () => {
  const node: FakeNode = {
    type: "CallExpression",
    callee: { type: "ArrowFunctionExpression" },
    arguments: [{ type: "Literal" }],
    parent: null,
  };
  expect(reports(node)).toEqual([MESSAGE]);
});

test("a call of a named function is not reported", () => {
  const node: FakeNode = { type: "CallExpression", callee: { type: "Identifier", name: "helper" } };
  expect(reports(node)).toEqual([]);
});

test("a member call is not reported", () => {
  const node: FakeNode = {
    type: "CallExpression",
    callee: {
      type: "MemberExpression",
      object: { type: "Identifier", name: "helpers" },
      property: { type: "Identifier", name: "run" },
    },
  };
  expect(reports(node)).toEqual([]);
});

test("an inline IIFE in a JSX expression container is not reported", () => {
  const container: FakeNode = { type: "JSXExpressionContainer", parent: { type: "JSXElement" } };
  expect(reports(inlineCall("ArrowFunctionExpression", container))).toEqual([]);
});

test("an inline IIFE under a JSX expression container is not reported", () => {
  const container: FakeNode = {
    type: "JSXExpressionContainer",
    parent: { type: "JSXElement" },
  };
  const binary: FakeNode = { type: "BinaryExpression", parent: container };
  expect(reports(inlineCall("FunctionExpression", binary))).toEqual([]);
});
