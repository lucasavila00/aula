// The local oxlint rules (`oxlint.config.ts` "jsPlugins").
//
// `aula/no-catch`: a failure that goes up to the top is thrown where it happens, and nothing
// between catches it; a failure that a caller handles is an `Either` (docs/agents/development.md#errors).
// Only the files of the rule's `files` option may catch: the top-level handler of each process,
// `user-code.ts` (chapter and kit code) and the adapters of platform APIs that report a handled
// failure only by a throw. A new catch needs a change to that list, not a comment. The rule also
// reports the catches that are not a `catch`: `.then(onDone, onFail)` and `Promise.allSettled`.
//
// `aula/no-swallow`: in every file, also in the files that may catch, a rejection handler that
// does nothing hides the error: `.catch(() => undefined)`, `.catch(() => {})`,
// `.catch(() => null)`, and the same handler as the second argument of `.then`. Handle the error,
// or let it go up to the top-level handler. oxlint's `no-empty` rejects an empty `catch {}`.
//
// `aula/no-strict-nullish-comparison` (#1466, ported from q's `no-strict-nullish-comparison`):
// `null` and `undefined` are the same absent value, so a strict comparison to either one
// (`=== null`, `!== undefined`, ...) is a mistake: it picks a spelling of absent. Use `== null`
// or `!= null`, which match both.
//
// `aula/no-incomplete-nullish-types` (#1466, ported from q's `no-incomplete-nullish-types`):
// a type that allows absent allows both spellings or neither: a union with exactly one of
// `null` / `undefined` is incomplete, and an optional declaration (`x?: T`, an optional tuple
// member, a `TSOptionalType`) whose type allows neither is incomplete, because under
// `exactOptionalPropertyTypes` it would reject an explicitly absent value the code passes
// around equating the two. The form is `T | null | undefined`, and for an optional property
// `x?: T | null | undefined`. An optional method signature is always reported: it cannot
// carry `null | undefined`, so write it as an optional function-valued property
// (`foo?: ((args) => Ret) | null | undefined`).
//
// `aula/no-useless-function-forwarder`: a named function whose only statement returns a call that
// forwards every parameter, in order, to another function (identifier or member root that is not
// itself a parameter), an `await` of such a call, a single-props JSX spread (`(props) => <C
// {...props} />`), or a top-level `const f = g.bind(...)`. Use the called function directly
// instead. A wrapper that reshapes its parameters (defaults, destructuring, rest, reordering,
// explicit type arguments) or declares a type predicate is not this pattern.
//
// `aula/no-nullish-coalesce-noop` (#1471, ported from q's `no-nullish-coalesce-noop`):
// `x ?? null` and `x ?? undefined` change nothing, because `null` and `undefined` are the
// same absent value (#1466): keep `x`. A fallback that carries a real value is not this rule.
//
// `aula/no-inline-iife`: an inline IIFE (`(() => ...)()`, `(function () {...})()`) hides the
// helper it calls at its use site: declare a named helper function and call it there instead.
// An IIFE inside a JSX expression container is not reported.

interface Node {
  type: string;
  name?: string | null | undefined;
  operator?: string | null | undefined;
  value: unknown;
  optional?: boolean | null | undefined;
  left?: Node | null | undefined;
  right?: Node | null | undefined;
  types?: readonly Node[] | null | undefined;
  typeAnnotation?: Node | null | undefined;
  elementType?: Node | null | undefined;
  argument?: Node | null | undefined;
  body?: Node | readonly Node[] | null | undefined;
  arguments?: readonly Node[] | null | undefined;
  callee?:
    | {
        type: string;
        computed?: boolean | null | undefined;
        object?: Node | null | undefined;
        property?: Node | null | undefined;
      }
    | null
    | undefined;
  computed?: boolean | null | undefined;
  object?: Node | null | undefined;
  property?: Node | null | undefined;
  id?: Node | null | undefined;
  params?: readonly Node[] | null | undefined;
  returnType?: Node | null | undefined;
  typeArguments?: Record<string, unknown> | null | undefined;
  typeParameters?: Record<string, unknown> | null | undefined;
  init?: Node | null | undefined;
  children?: readonly Node[] | null | undefined;
  openingElement?: Node | null | undefined;
  attributes?: readonly Node[] | null | undefined;
  expression?: Node | null | undefined;
  parent?: Node | null | undefined;
}

interface Context {
  readonly cwd: string;
  readonly filename: string;
  readonly options: readonly unknown[];
  report(problem: { node: Node; message: string }): void;
}

const MESSAGE =
  "do not catch: throw where the failure happens and let it go up, or return an Either that the caller branches on (docs/agents/development.md#errors)";

/** The files that may catch: the `files` option, paths from the workspace root. */
function allowed(context: Context): readonly string[] {
  const [first] = context.options;
  const files: unknown = typeof first === "object" && first != null ? Reflect.get(first, "files") : undefined;
  return Array.isArray(files) ? files.filter((f): f is string => typeof f === "string") : [];
}

const SWALLOW =
  "do not swallow an error: handle it, or let it go up to the top-level handler (docs/agents/development.md#errors)";

/** True when `node` carries nothing: no node, `undefined`, `void x` or a literal (`null` too). */
function nothing(node: Node | null | undefined): boolean {
  if (node == null) return true;
  if (node.type === "Identifier") return node.name === "undefined";
  if (node.type === "Literal") return true;
  return node.type === "UnaryExpression" && node.operator === "void";
}

const IIFE = "do not inline an IIFE: declare a named helper function and call it";

/** True when an ancestor of `node` is a JSX expression container. */
function inJsx(node: Node): boolean {
  let current = node.parent;
  while (current != null) {
    if (current.type === "JSXExpressionContainer") return true;
    current = current.parent;
  }
  return false;
}

/** True when `node` is a function that drops the error that it gets: its body is empty, or it
 * returns only a value that carries nothing. */
function swallows(node: Node | null | undefined): boolean {
  if (node?.type !== "ArrowFunctionExpression" && node?.type !== "FunctionExpression") return false;
  const body = node.body;
  if (body == null || !("type" in body)) return false;
  if (body.type !== "BlockStatement") return nothing(body);
  const statements = body.body == null || "type" in body.body ? [] : body.body;
  const [only] = statements;
  if (only == null) return true;
  return statements.length === 1 && only.type === "ReturnStatement" && nothing(only.argument);
}

const STRICT_EQUALITY = "Use `== null` when checking for null or undefined: they are the same absent value.";
const STRICT_INEQUALITY = "Use `!= null` when checking for null or undefined: they are the same absent value.";
const INCOMPLETE_UNION =
  "Include both `null` and `undefined` in a nullish union: they are the same absent value, so one without the other picks a spelling of absent.";
const OPTIONAL_WITHOUT_NULLISH =
  "An optional declaration must include `null | undefined` in its type: absent is `null` and `undefined` alike.";
const OPTIONAL_METHOD =
  "An optional method signature cannot include `null | undefined`: use an optional function-valued property type instead.";
const COALESCE_NOOP =
  "Remove the nullish coalescing to `null` or `undefined`: it changes nothing, because they are the same absent value; keep the left value.";

/** True when `node` spells absent on one side of a comparison: the `null` literal or `undefined`. */
function nullishOperand(node: Node | null | undefined): boolean {
  if (node == null) return false;
  return (node.type === "Literal" && node.value == null) || (node.type === "Identifier" && node.name === "undefined");
}

/** The type node of a type annotation, unwrapping the annotation node and parentheses. */
function typeNodeOf(typeAnnotation: Node | null | undefined): Node | null | undefined {
  if (typeAnnotation == null) return undefined;
  const inner = typeAnnotation.type === "TSTypeAnnotation" ? typeAnnotation.typeAnnotation : typeAnnotation;
  if (inner == null) return undefined;
  return inner.type === "TSParenthesizedType" ? typeNodeOf(inner.typeAnnotation) : inner;
}

/** The members of the union `typeAnnotation` names, or the single type it names. */
function unionTypesOf(typeAnnotation: Node | null | undefined): readonly Node[] {
  const node = typeNodeOf(typeAnnotation);
  if (node == null) return [];
  return node.type === "TSUnionType" ? (node.types ?? []) : [node];
}

/** True when `types` has a member of the TS node type `kind`. */
function hasType(types: readonly Node[], kind: string): boolean {
  return types.some((member) => typeNodeOf(member)?.type === kind);
}

const FORWARDER =
  "avoid useless function forwarders: use the called function directly instead (packages/dev-scripts/lint-plugin.ts)";

/** The parameter names of `node`, or null when a parameter is not a plain identifier (a default,
 * a destructuring, a rest parameter): such a wrapper reshapes its arguments and is kept. */
function simpleParamNames(node: Node): readonly string[] | null | undefined {
  const names: string[] = [];
  for (const param of node.params ?? []) {
    if (param.type !== "Identifier" || typeof param.name !== "string") return null;
    names.push(param.name);
  }
  return names;
}

/** The one expression `node` returns: an arrow's expression body, or a block whose only statement
 * is a return with an argument. Null otherwise. */
function onlyReturned(node: Node): Node | null | undefined {
  const body = node.body;
  if (body == null || !("type" in body)) return null;
  if (node.type === "ArrowFunctionExpression" && body.type !== "BlockStatement") return body;
  if (body.type !== "BlockStatement") return null;
  const nested = body.body;
  const statements: readonly Node[] = Array.isArray(nested) ? nested : [];
  if (statements.length !== 1) return null;
  const [statement] = statements;
  if (statement?.type !== "ReturnStatement" || statement.argument == null) return null;
  return statement.argument;
}

/** `await x` forwards like `x`: the awaited expression is the forwarded call. */
function unwrapAwait(node: Node | null | undefined): Node | null | undefined {
  if (node == null) return null;
  return node.type === "AwaitExpression" ? node.argument : node;
}

/** The name a function is bound to: a declaration's own name, or the variable an arrow or
 * function expression is assigned to. Null for an anonymous function and for a method. */
function aliasOf(node: Node): string | null | undefined {
  if (node.type === "FunctionDeclaration") return node.id?.name;
  const parent = node.parent;
  if (parent?.type === "VariableDeclarator" && parent.id?.type === "Identifier") {
    return parent.id.name;
  }
  return null;
}

/** True when a JSX child carries something: non-blank text, or an expression that is not empty. */
function meaningfulJsxChild(child: Node): boolean {
  if (child.type === "JSXText") return typeof child.value === "string" && child.value.trim() !== "";
  if (child.type === "JSXExpressionContainer") return child.expression?.type !== "JSXEmptyExpression";
  return true;
}

/** `(props) => <C {...props} />`: one uppercase component, no children, one spread attribute. */
function isSinglePropsJsxForwarder(node: Node, param: string, alias: string): boolean {
  if (node.type !== "JSXElement") return false;
  const opening = node.openingElement;
  if (opening == null) return false;
  const elementName: unknown = Reflect.get(opening, "name");
  if (typeof elementName !== "object" || elementName == null) return false;
  const component: unknown = Reflect.get(elementName, "name");
  if (Reflect.get(elementName, "type") !== "JSXIdentifier" || typeof component !== "string") return false;
  if (component === alias || !/^[A-Z]/.test(component)) return false;
  if ((node.children ?? []).some(meaningfulJsxChild)) return false;
  const attributes = opening.attributes ?? [];
  if (attributes.length !== 1) return false;
  const [attribute] = attributes;
  return (
    attribute?.type === "JSXSpreadAttribute" &&
    attribute.argument?.type === "Identifier" &&
    attribute.argument.name === param
  );
}

/** The root identifier of a static member chain (`ctx.ui.open`), or null when the chain is
 * computed, dynamic, or rooted at something that is not an identifier. */
type Callee = NonNullable<Node["callee"]>;

function staticRoot(callee: Callee | Node): string | null | undefined {
  let current: Callee | Node = callee;
  while (current.type === "MemberExpression") {
    if (current.computed || current.property?.type !== "Identifier" || current.object == null) return null;
    current = current.object;
  }
  const root: unknown = Reflect.get(current, "name");
  return current.type === "Identifier" && typeof root === "string" ? root : null;
}

/** True when `callee` is some other function: an identifier that is not the wrapper itself, or a
 * member chain whose root is not one of the wrapper's parameters (a method forwarder through a
 * parameter, such as `(obj, a) => obj.g(obj, a)`, forwards its receiver too and is kept). */
function isForwarderCallee(
  callee: Callee | Node | null | undefined,
  alias: string,
  params: readonly string[],
): boolean {
  if (callee == null) return false;
  if (callee.type === "Identifier") {
    const name: unknown = Reflect.get(callee, "name");
    return typeof name === "string" && name !== alias;
  }
  if (callee.type !== "MemberExpression") return false;
  const root = staticRoot(callee);
  return root != null && !params.includes(root);
}

/** True when `declarator` sits at the top of the module: directly in the program, or in an
 * exported declaration there. */
function isTopLevel(declarator: Node): boolean {
  const declaration = declarator.parent;
  const parent = declaration?.parent;
  if (declaration?.type !== "VariableDeclaration") return false;
  return parent?.type === "Program" || (parent?.type === "ExportNamedDeclaration" && parent.parent?.type === "Program");
}

/** True for a `.bind(...)` call: `const f = g.bind(thisArg)`. */
function isBindCall(node: Node | null | undefined): boolean {
  return (
    node?.type === "CallExpression" &&
    node.callee?.type === "MemberExpression" &&
    node.callee.computed !== true &&
    node.callee.property?.type === "Identifier" &&
    node.callee.property.name === "bind"
  );
}

export default {
  meta: { name: "aula" },
  rules: {
    "no-catch": {
      meta: {
        schema: [
          {
            type: "object",
            properties: { files: { type: "array", items: { type: "string" } } },
            additionalProperties: false,
          },
        ],
      },
      create: (context: Context) => {
        const file = context.filename.startsWith(`${context.cwd}/`)
          ? context.filename.slice(context.cwd.length + 1)
          : context.filename;
        if (allowed(context).includes(file)) return {};
        return {
          CatchClause: (node: Node) => {
            context.report({ node, message: MESSAGE });
          },
          CallExpression: (node: Node) => {
            const callee = node.callee;
            const property = callee?.type === "MemberExpression" ? callee.property : undefined;
            if (property == null) return;
            // At the name: the place of the `.catch(` or `.then(` of a chain.
            if (property.name === "catch") context.report({ node: property, message: MESSAGE });
            if (property.name === "then" && (node.arguments?.length ?? 0) >= 2) {
              context.report({ node: property, message: MESSAGE });
            }
            if (property.name === "allSettled" && callee?.object?.name === "Promise") {
              context.report({ node: property, message: MESSAGE });
            }
          },
        };
      },
    },
    "no-swallow": {
      create: (context: Context) => ({
        CallExpression: (node: Node) => {
          const callee = node.callee;
          const property = callee?.type === "MemberExpression" ? callee.property : undefined;
          const args = node.arguments ?? [];
          const handler = property?.name === "catch" ? args[0] : property?.name === "then" ? args[1] : undefined;
          if (property != null && swallows(handler)) context.report({ node: property, message: SWALLOW });
        },
      }),
    },
    "no-useless-function-forwarder": {
      meta: {
        type: "problem",
        docs: { description: "Disallow functions that only forward their parameters to another function." },
        messages: { noUselessFunctionForwarder: FORWARDER },
        schema: [],
      },
      create: (context: Context) => {
        const check = (node: Node) => {
          const alias = aliasOf(node);
          if (alias == null) return;
          if (node.returnType?.typeAnnotation?.type === "TSTypePredicate") return;
          const params = simpleParamNames(node);
          if (params == null) return;
          const expression = unwrapAwait(onlyReturned(node));
          const [onlyParam] = params;
          if (onlyParam != null && expression != null && isSinglePropsJsxForwarder(expression, onlyParam, alias)) {
            context.report({ node, message: FORWARDER });
            return;
          }
          if (
            expression?.type !== "CallExpression" ||
            expression.typeArguments != null ||
            expression.typeParameters != null ||
            !isForwarderCallee(expression.callee, alias, params)
          ) {
            return;
          }
          const args = expression.arguments ?? [];
          if (args.length !== params.length) return;
          for (let index = 0; index < args.length; index += 1) {
            const argument = args[index];
            if (argument?.type !== "Identifier" || argument.name !== params[index]) return;
          }
          context.report({ node, message: FORWARDER });
        };
        return {
          ArrowFunctionExpression: check,
          FunctionDeclaration: check,
          FunctionExpression: check,
          VariableDeclarator: (node: Node) => {
            if (node.id?.type !== "Identifier") return;
            if (!isTopLevel(node)) return;
            if (!isBindCall(node.init)) return;
            context.report({ node, message: FORWARDER });
          },
        };
      },
    },
    "no-inline-iife": {
      create: (context: Context) => ({
        CallExpression: (node: Node) => {
          const callee = node.callee;
          if (callee?.type !== "ArrowFunctionExpression" && callee?.type !== "FunctionExpression") return;
          if (inJsx(node)) return;
          context.report({ node, message: IIFE });
        },
      }),
    },
    "no-strict-nullish-comparison": {
      create: (context: Context) => ({
        BinaryExpression: (node: Node) => {
          if (node.operator !== "===" && node.operator !== "!==") return;
          if (!nullishOperand(node.left) && !nullishOperand(node.right)) return;
          context.report({ node, message: node.operator === "===" ? STRICT_EQUALITY : STRICT_INEQUALITY });
        },
      }),
    },
    "no-incomplete-nullish-types": {
      create: (context: Context) => {
        const checkOptionalType = (node: Node, typeAnnotation: Node | null | undefined) => {
          const types = unionTypesOf(typeAnnotation);
          if (hasType(types, "TSNullKeyword") || hasType(types, "TSUndefinedKeyword")) return;
          context.report({ node, message: OPTIONAL_WITHOUT_NULLISH });
        };
        return {
          Identifier: (node: Node) => {
            if (node.optional && node.typeAnnotation != null) checkOptionalType(node, node.typeAnnotation);
          },
          PropertyDefinition: (node: Node) => {
            if (node.optional) checkOptionalType(node, node.typeAnnotation);
          },
          TSMethodSignature: (node: Node) => {
            if (node.optional) context.report({ node, message: OPTIONAL_METHOD });
          },
          TSNamedTupleMember: (node: Node) => {
            if (node.optional) checkOptionalType(node, node.elementType);
          },
          TSOptionalType: (node: Node) => {
            checkOptionalType(node, node.typeAnnotation);
          },
          TSPropertySignature: (node: Node) => {
            if (node.optional) checkOptionalType(node, node.typeAnnotation);
          },
          TSUnionType: (node: Node) => {
            const types = node.types ?? [];
            const hasNull = hasType(types, "TSNullKeyword");
            const hasUndefined = hasType(types, "TSUndefinedKeyword");
            if (hasNull === hasUndefined) return;
            context.report({ node, message: INCOMPLETE_UNION });
          },
        };
      },
    },
    "no-nullish-coalesce-noop": {
      create: (context: Context) => ({
        LogicalExpression: (node: Node) => {
          if (node.operator !== "??" || !nullishOperand(node.right)) return;
          context.report({ node, message: COALESCE_NOOP });
        },
      }),
    },
  },
};
