// The local oxlint rules (`.oxlintrc.json` "jsPlugins").
//
// `aula/no-catch`: an error goes up to the boundary that reports it (the CLI entry, the `aula
// web` request handler, the app's top level, the engine host). The code that knows the problem
// throws it with the fix in its message, and no other code catches it. A boundary, or a catch
// that handles the error (a default value, for example), has an `oxlint-disable-next-line
// aula/no-catch -- <why>` comment.

interface Node {
  type: string;
  callee?: { type: string; property?: Node & { name?: string } };
}

interface Context {
  report(problem: { node: Node; message: string }): void;
}

const MESSAGE =
  "do not catch: throw the error where the problem is, with the fix in its message, and let the boundary report it (docs/agents/development.md#errors)";

export default {
  meta: { name: "aula" },
  rules: {
    "no-catch": {
      create: (context: Context) => ({
        CatchClause: (node: Node) => {
          context.report({ node, message: MESSAGE });
        },
        CallExpression: (node: Node) => {
          // At the `catch` name: the comment goes above the `.catch(` line of a chain.
          const name = node.callee?.type === "MemberExpression" ? node.callee.property : undefined;
          if (name?.name === "catch") context.report({ node: name, message: MESSAGE });
        },
      }),
    },
  },
};
