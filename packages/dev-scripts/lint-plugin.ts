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
// `aula/no-useless-type-alias`: a type alias with no type parameters whose type is one plain
// type name (`type X = Y`), and an empty interface that extends one plain type name
// (`interface X extends Y {}`), add no meaning to `Y`: use `Y` directly. Aliases and interfaces
// with type parameters, a parameterized target, a qualified name (`type X = Ns.Y`) or members of
// their own are not reported. Two exemptions, because there the name itself is the point: an
// exported alias or interface (its name is the API of its module — in `m`, `Mobject` is the
// Manim name for what the class `MobjectClass` makes), and the index file of a package
// (`packages/<pkg>/src/**/index.ts`, outside fixtures), whose names are gathered as the
// package's public surface.

interface Node {
  type: string;
  name?: string;
  operator?: string;
  argument?: Node | null;
  body?: Node | readonly Node[];
  arguments?: readonly Node[];
  callee?: { type: string; object?: Node; property?: Node };
  declaration?: Node;
  expression?: Node;
  extends?: readonly Node[];
  id?: Node;
  local?: Node;
  source?: Node | null;
  specifiers?: readonly Node[];
  typeAnnotation?: Node;
  typeArguments?: unknown;
  typeName?: Node;
  typeParameters?: unknown;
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

const ALIAS = "Avoid one-to-one type aliases. Use the original type name directly.";

/** True when `node` carries type parameters or type arguments. */
function hasTypeParameters(node: Node | undefined): boolean {
  return node?.typeParameters != null || node?.typeArguments != null;
}

/** True when `heritage` is a plain type name with no type arguments (`extends Y`). */
function isPlainIdentifierHeritage(heritage: Node): boolean {
  return heritage.expression?.type === "Identifier" && !hasTypeParameters(heritage);
}

/** The file of `context` from the workspace root, when it is under it. */
function fromRoot(context: Context): string {
  return context.filename.startsWith(`${context.cwd}/`)
    ? context.filename.slice(context.cwd.length + 1)
    : context.filename;
}

/** True for the index file of a package, outside fixtures: fixture index files are chapters
 * and projects of their own, not a package entry. */
function isPackageIndexFile(context: Context): boolean {
  const file = fromRoot(context);
  return /^packages\/[^/]+\/src\/(?:[^/]+\/)*index\.tsx?$/.test(file) && !file.includes("/fixtures/");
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
        if (allowed(context).includes(fromRoot(context))) return {};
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
    "no-useless-type-alias": {
      meta: {
        type: "problem",
        docs: {
          description: "Disallow one-to-one TypeScript type aliases and empty interface aliases.",
        },
        schema: [],
      },
      create: (context: Context) => {
        if (isPackageIndexFile(context)) return {};
        // Exported names are collected for the whole file and the candidates are reported at
        // its end, so an alias exported by a list at the bottom (`export { X }`) is exempt too.
        const candidates: Node[] = [];
        const exported = new Set<string>();
        const noteExported = (node: Node | undefined): void => {
          if (node?.name !== undefined) exported.add(node.name);
        };
        return {
          ExportNamedDeclaration: (node: Node) => {
            noteExported(node.declaration?.id);
            // A list with a source (`export { X } from "..."`) exports that module's name, not
            // a declaration of this file.
            if (node.source == null) {
              for (const specifier of node.specifiers ?? []) noteExported(specifier.local);
            }
          },
          TSTypeAliasDeclaration: (node: Node) => {
            const typeAnnotation = node.typeAnnotation;
            if (
              node.typeParameters != null ||
              typeAnnotation?.type !== "TSTypeReference" ||
              hasTypeParameters(typeAnnotation) ||
              typeAnnotation.typeName?.type !== "Identifier"
            ) {
              return;
            }
            candidates.push(node);
          },
          TSInterfaceDeclaration: (node: Node) => {
            const [heritage] = node.extends ?? [];
            const body = node.body;
            const members = body !== undefined && "type" in body ? body.body : undefined;
            if (
              node.typeParameters != null ||
              !Array.isArray(members) ||
              members.length !== 0 ||
              (node.extends?.length ?? 0) !== 1 ||
              heritage === undefined ||
              !isPlainIdentifierHeritage(heritage)
            ) {
              return;
            }
            candidates.push(node);
          },
          "Program:exit": () => {
            for (const node of candidates) {
              if (!exported.has(node.id?.name ?? "")) context.report({ node, message: ALIAS });
            }
          },
        };
      },
    },
  },
};
