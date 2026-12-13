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
// `aula/no-inline-import-type`: an inline import type member expression (`import("./y").T`)
// hides the dependency of the file on `./y` at its use site. Name the type with a top-level
// `import type` and use the name. A bare `import("./y")`, with no qualifier, is not this pattern.

interface Node {
  type: string;
  name?: string;
  operator?: string;
  argument?: Node | null;
  body?: Node | readonly Node[];
  arguments?: readonly Node[];
  callee?: { type: string; object?: Node; property?: Node };
  qualifier?: Node | null;
  left?: Node | null;
  right?: Node | null;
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
  const files: unknown = typeof first === "object" && first !== null ? Reflect.get(first, "files") : undefined;
  return Array.isArray(files) ? files.filter((f): f is string => typeof f === "string") : [];
}

const SWALLOW =
  "do not swallow an error: handle it, or let it go up to the top-level handler (docs/agents/development.md#errors)";

const INLINE_IMPORT_TYPE =
  "use a module-level import type instead of an inline import type member expression: import the type at the top and name it there";

/** True when `node` carries nothing: no node, `undefined`, `void x` or a literal (`null` too). */
function nothing(node: Node | null | undefined): boolean {
  if (node === null || node === undefined) return true;
  if (node.type === "Identifier") return node.name === "undefined";
  if (node.type === "Literal") return true;
  return node.type === "UnaryExpression" && node.operator === "void";
}

/** True when `node` is a function that drops the error that it gets: its body is empty, or it
 * returns only a value that carries nothing. */
function swallows(node: Node | undefined): boolean {
  if (node?.type !== "ArrowFunctionExpression" && node?.type !== "FunctionExpression") return false;
  const body = node.body;
  if (body === undefined || !("type" in body)) return false;
  if (body.type !== "BlockStatement") return nothing(body);
  const statements = body.body === undefined || "type" in body.body ? [] : body.body;
  const [only] = statements;
  if (only === undefined) return true;
  return statements.length === 1 && only.type === "ReturnStatement" && nothing(only.argument);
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
            if (property === undefined) return;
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
          if (property !== undefined && swallows(handler)) context.report({ node: property, message: SWALLOW });
        },
      }),
    },
    "no-inline-import-type": {
      create: (context: Context) => ({
        TSImportType: (node: Node) => {
          if (node.qualifier == null) return;
          context.report({ node, message: INLINE_IMPORT_TYPE });
        },
      }),
    },
  },
};
