// `aula/no-useless-function-forwarder` (lint-plugin.ts): a named function whose only statement
// forwards every parameter, in order, to another function is reported, as is a single-props JSX
// spread and a top-level `const f = g.bind(...)`. A wrapper that reshapes its parameters (a
// default, a destructuring, a rest parameter, a reordering, explicit type arguments), declares a
// type predicate, calls itself, or forwards through one of its own parameters is not this
// pattern. The rule is driven here with a plain fake context: the visitors for function and
// variable declarator nodes, and the messages they report.
import { expect, test } from "vitest";

import plugin from "../lint-plugin.ts";

const MESSAGE =
  "avoid useless function forwarders: use the called function directly instead (packages/dev-scripts/lint-plugin.ts)";

const rule = plugin.rules["no-useless-function-forwarder"];
type Node = Parameters<ReturnType<typeof rule.create>["ArrowFunctionExpression"]>[0];

/** The messages `aula/no-useless-function-forwarder` reports for one function node shape. */
function functionMessages(node: Node): string[] {
  const messages: string[] = [];
  const visitors = rule.create({
    cwd: "/repo",
    filename: "/repo/probe.ts",
    options: [],
    report: (problem) => {
      messages.push(problem.message);
    },
  });
  if (node.type === "FunctionDeclaration") visitors.FunctionDeclaration(node);
  else visitors.ArrowFunctionExpression(node);
  return messages;
}

/** The messages the rule reports for one variable declarator node shape. */
function declaratorMessages(node: Node): string[] {
  const messages: string[] = [];
  const visitors = rule.create({
    cwd: "/repo",
    filename: "/repo/probe.ts",
    options: [],
    report: (problem) => {
      messages.push(problem.message);
    },
  });
  visitors.VariableDeclarator(node);
  return messages;
}

const ident = (name: string): Node => ({ type: "Identifier", value: undefined, name });

const member = (object: Node, property: string, computed: boolean): Node => ({
  type: "MemberExpression",
  value: undefined,
  object,
  property: ident(property),
  computed,
});

const call = (callee: Node, ...args: Node[]): Node => ({
  type: "CallExpression",
  value: undefined,
  callee,
  arguments: args,
});

/** `(params) => body`, bound to `alias` when one is given (the variable declarator parent). */
const arrow = (params: Node[], body: Node, alias?: string | null | undefined): Node => ({
  type: "ArrowFunctionExpression",
  value: undefined,
  params,
  body,
  ...(alias == null ? {} : { parent: { type: "VariableDeclarator", value: undefined, id: ident(alias) } }),
});

/** `function name(params) { return returned; }` */
const declaration = (name: string, params: Node[], returned: Node): Node => ({
  type: "FunctionDeclaration",
  value: undefined,
  id: ident(name),
  params,
  body: {
    type: "BlockStatement",
    value: undefined,
    body: [{ type: "ReturnStatement", value: undefined, argument: returned }],
  },
});

/** `<Component {...props} />` shapes: the AST holds the element name as a JSXIdentifier node
 * where the plugin's Node type holds a string, so that one slot is set by reflection. */
function jsxForwarder(children: Node[], extraAttribute: boolean, alias: string): Node {
  const opening: Node = {
    type: "JSXOpeningElement",
    value: undefined,
    attributes: [
      { type: "JSXSpreadAttribute", value: undefined, argument: ident("props") },
      ...(extraAttribute ? [{ type: "JSXAttribute", value: undefined }] : []),
    ],
  };
  Reflect.set(opening, "name", { type: "JSXIdentifier", value: undefined, name: "Inner" });
  return {
    type: "ArrowFunctionExpression",
    value: undefined,
    params: [ident("props")],
    body: { type: "JSXElement", value: undefined, openingElement: opening, children },
    parent: { type: "VariableDeclarator", value: undefined, id: ident(alias) },
  };
}

test("an arrow that forwards every parameter in order is reported", () => {
  expect(functionMessages(arrow([ident("a"), ident("b")], call(ident("g"), ident("a"), ident("b")), "f"))).toEqual([
    MESSAGE,
  ]);
});

test("a function declaration that only returns a forwarding call is reported", () => {
  expect(functionMessages(declaration("f", [ident("a")], call(ident("g"), ident("a"))))).toEqual([MESSAGE]);
});

test("a returned await of a forwarding call is reported", () => {
  const awaited: Node = { type: "AwaitExpression", value: undefined, argument: call(ident("g"), ident("a")) };
  expect(functionMessages(declaration("f", [ident("a")], awaited))).toEqual([MESSAGE]);
});

test("a forwarder to a member chain whose root is no parameter is reported", () => {
  expect(functionMessages(arrow([ident("a")], call(member(ident("ctx"), "run", false), ident("a")), "f"))).toEqual([
    MESSAGE,
  ]);
});

test("a single-props JSX spread forwarder is reported", () => {
  expect(functionMessages(jsxForwarder([], false, "Outer"))).toEqual([MESSAGE]);
});

test("a JSX forwarder with a child or another attribute is not reported", () => {
  expect(functionMessages(jsxForwarder([{ type: "JSXText", value: "x" }], false, "Outer"))).toEqual([]);
  expect(functionMessages(jsxForwarder([], true, "Outer"))).toEqual([]);
});

test("reordered or fewer arguments than parameters are not reported", () => {
  expect(functionMessages(arrow([ident("a"), ident("b")], call(ident("g"), ident("b"), ident("a")), "f"))).toEqual([]);
  expect(functionMessages(arrow([ident("a"), ident("b")], call(ident("g"), ident("a")), "f"))).toEqual([]);
});

test("a wrapper with a default, a destructuring, or a rest parameter is not reported", () => {
  const withDefault: Node = { type: "AssignmentPattern", value: undefined, left: ident("a") };
  expect(functionMessages(arrow([withDefault], call(ident("g"), ident("a")), "f"))).toEqual([]);
  const destructured: Node = { type: "ObjectPattern", value: undefined };
  expect(functionMessages(arrow([destructured], call(ident("g"), destructured), "f"))).toEqual([]);
  const rest: Node = { type: "RestElement", value: undefined, argument: ident("args") };
  expect(functionMessages(arrow([rest], call(ident("g"), rest), "f"))).toEqual([]);
});

test("a call to itself, or through one of its own parameters, is not reported", () => {
  expect(functionMessages(arrow([ident("a")], call(ident("f"), ident("a")), "f"))).toEqual([]);
  expect(
    functionMessages(
      arrow([ident("obj"), ident("a")], call(member(ident("obj"), "run", false), ident("obj"), ident("a")), "f"),
    ),
  ).toEqual([]);
});

test("a call with explicit type arguments, or a type predicate return, is not reported", () => {
  const typed: Node = { ...call(ident("g"), ident("a")), typeArguments: { type: "TSTypeReference", value: undefined } };
  expect(functionMessages(arrow([ident("a")], typed, "f"))).toEqual([]);
  const predicate: Node = {
    ...declaration("f", [ident("a")], call(ident("g"), ident("a"))),
    returnType: {
      type: "TSAnnotation",
      value: undefined,
      typeAnnotation: { type: "TSTypePredicate", value: undefined },
    },
  };
  expect(functionMessages(predicate)).toEqual([]);
});

test("an anonymous arrow and a computed member call are not reported", () => {
  expect(functionMessages(arrow([ident("a")], call(ident("g"), ident("a"))))).toEqual([]);
  expect(functionMessages(arrow([ident("a")], call(member(ident("ctx"), "run", true), ident("a")), "f"))).toEqual([]);
});

test("a top-level bind alias is reported, an exported one too", () => {
  const bind = call(member(ident("g"), "bind", false), { type: "ThisExpression", value: undefined });
  const atTop = (parent: Node): Node => ({
    type: "VariableDeclarator",
    value: undefined,
    id: ident("f"),
    init: bind,
    parent,
  });
  const program: Node = { type: "Program", value: undefined };
  const exportDeclaration: Node = { type: "VariableDeclaration", value: undefined, parent: program };
  const exported: Node = { type: "ExportNamedDeclaration", value: undefined, parent: program };
  expect(declaratorMessages(atTop(exportDeclaration))).toEqual([MESSAGE]);
  expect(declaratorMessages(atTop({ type: "VariableDeclaration", value: undefined, parent: exported }))).toEqual([
    MESSAGE,
  ]);
});

test("a nested bind alias is not reported", () => {
  const bind = call(member(ident("g"), "bind", false), { type: "ThisExpression", value: undefined });
  const nested: Node = {
    type: "VariableDeclarator",
    value: undefined,
    id: ident("f"),
    init: bind,
    parent: { type: "VariableDeclaration", value: undefined, parent: { type: "BlockStatement", value: undefined } },
  };
  expect(declaratorMessages(nested)).toEqual([]);
});
