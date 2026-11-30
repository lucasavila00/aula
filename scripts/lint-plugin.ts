// The local oxlint rules (`.oxlintrc.json` "jsPlugins").
//
// `aula/no-catch`: a failure that goes up to the top is thrown where it happens, and nothing
// between catches it; a failure that a caller handles is an `Either` (docs/agents/development.md#errors).
// Only the files of the rule's `files` option may catch: the top-level handler of each process,
// `user-code.ts` (chapter and kit code) and the adapters of platform APIs that report a handled
// failure only by a throw. A new catch needs a change to that list, not a comment. The rule also
// reports the catches that are not a `catch`: `.then(onDone, onFail)` and `Promise.allSettled`.

interface Node {
  type: string;
  name?: string;
  arguments?: readonly Node[];
  callee?: { type: string; object?: Node; property?: Node };
}

interface Context {
  readonly cwd: string;
  readonly filename: string;
  readonly options: readonly unknown[];
  report(problem: { node: Node; message: string }): void;
}

const MESSAGE =
<<<<<<< HEAD
  "do not catch: throw where the failure happens and let it go up, or return an Either that the caller branches on (docs/agents/development.md#errors)";

/** The files that may catch: the `files` option, paths from the workspace root. */
function allowed(context: Context): readonly string[] {
  const [first] = context.options;
  const files: unknown = typeof first === "object" && first !== null ? Reflect.get(first, "files") : undefined;
  return Array.isArray(files) ? files.filter((f): f is string => typeof f === "string") : [];
}
=======
  "do not catch: throw the error where the problem is, with the fix in its message, and let the boundary report it (docs/agents/development.md#errors)";
>>>>>>> either-engine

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
  },
};
