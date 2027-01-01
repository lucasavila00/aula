// The local oxlint rules (`oxlint.config.ts` "jsPlugins").
//
// `aula/no-catch`: a failure that goes up to the top is thrown where it happens, and nothing
// between catches it; a failure that a caller handles is an `Either` (AGENTS.md#errors).
// Only the files of the rule's `files` option may catch: the top-level handler of each process,
// `user-code.ts` (chapter and kit code) and the adapters of platform APIs that report a handled
// failure only by a throw. An entry can name one function (`<file>#<function>`), so the rest of
// that file still holds no catch. A new catch needs a change to that list, not a comment: the
// rule reports any `oxlint-disable` of `aula/no-catch` or `aula/no-swallow`. The rule also
// reports the catches that are not a `catch`: `.then(onDone, onFail)` and `Promise.allSettled`.
//
// `aula/no-own-error-check`: checking aula's own errors (`Problems`) with
// `instanceof` turns a thrown failure into a value somewhere other than the top handler that
// reports it. Only the files of the rule's `files` option may check them.
//
// `aula/keep-cause`: a `new Error(…)` in a catch clause or a rejection handler wraps an error that
// a caller may show; pass `{ cause }` so the original error and its stack stay.
//
// `aula/no-swallow`: in every file, also in the files that may catch, a rejection handler that
// does nothing hides the error: `.catch(() => undefined)`, `.catch(() => {})`,
// `.catch(() => null)`, and the same handler as the second argument of `.then`. Handle the error,
// or let it go up to the top-level handler. oxlint's `no-empty` rejects an empty `catch {}`.
//
// `aula/no-inline-import-type`: an inline import type member expression (`import("./y").T`)
// hides the dependency of the file on `./y` at its use site. Name the type with a top-level
// `import type` and use the name. A bare `import("./y")`, with no qualifier, is not this pattern.
//
// `aula/no-useless-function-forwarder`: a named function whose only statement returns a call that
// forwards every parameter, in order, to another function (identifier or member root that is not
// itself a parameter), an `await` of such a call, a single-props JSX spread (`(props) => <C
// {...props} />`), or a top-level `const f = g.bind(...)`. Use the called function directly
// instead. A wrapper that reshapes its parameters (defaults, destructuring, rest, reordering,
// explicit type arguments) or declares a type predicate is not this pattern.
//
//
// `aula/no-useless-type-alias`: a type alias with no type parameters whose type is one plain
// type name (`type X = Y`), and an empty interface that extends one plain type name
// (`interface X extends Y {}`), add no meaning to `Y`: use `Y` directly. Aliases and interfaces
// with type parameters, a parameterized target, a qualified name (`type X = Ns.Y`) or members of
// their own are not reported. Two exemptions, because there the name itself is the point: an
// exported alias or interface (its name is the API of its module — in `m`, `Brace` is the
// Manim name for what the class `BraceMobject` makes), and the index file of a package
// (`packages/<pkg>/src/**/index.ts`, outside fixtures), whose names are gathered as the
// package's public surface.
//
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
// `aula/no-default-parameters` (#1469, ported from q's `no-default-parameters`): no parameter
// carries a default value (`function f(a = 1)`); callers pass the argument explicitly. The q
// rule also reports the defaults nested in a React component's props object (`({a = 1})` in a
// `.tsx` file), and only those nested forms. The one exemption is an explicit list of files
// (`PUBLIC_DEFAULT_FILES` below): the public API files, which stay convenient for their
// callers -- the Manim CE API that `m` exports (`Circle(radius = 1, ...)`), and `engine.ts`
// with the restored `@beff/aula` defaults (`paragraph(notes = {}, options = {})`). The rule
// does not check a listed file at all, not even its private helpers (the accepted tradeoff of
// a hand-kept list, instead of deriving the surface from `manim.ts` and the package entries).
// Everywhere else, exported and private alike, a default parameter is reported.

// `aula/no-re-export` (#1468, ported from q's `no-re-export`): a module that re-exports what
// another module defines hides where a name comes from, and gives one name two import paths.
// Only a package's public entry may re-export: the files named by the `exports` of its
// `package.json`, and `packages/aula/src/manim.ts`, the module of the `m` namespace
// (`@beff/aula`'s `m`). The rule derives the entries from each `package.json` at lint time
// (a test may pass fake manifests as the `manifests` option instead); no list is hand-kept.
// Everywhere else a re-export is reported: `export … from`, `export * from`, re-exporting an
// imported binding, `export const x = <imported (member)>`, and a file that only forwards
// imports (a barrel). Import the name from the module that defines it instead.
//
// `aula/no-nullish-coalesce-noop` (#1471, ported from q's `no-nullish-coalesce-noop`):
// `x ?? null` and `x ?? undefined` change nothing, because `null` and `undefined` are the
// same absent value (#1466): keep `x`. A fallback that carries a real value is not this rule.
//
// `aula/no-inline-iife`: an inline IIFE (`(() => ...)()`, `(function () {...})()`) hides the
// helper it calls at its use site: declare a named helper function and call it there instead.
// An IIFE inside a JSX expression container is not reported.
//
// `aula/stay-in-package` (#3920): a package or a crate uses another one only by its name, so that the
// package manager and the import rules see the use, and a private file stays private. The rule reports
// a path that goes into the folder of another package: in an import (`import type`, `import()`, `require`,
// `import.meta.resolve` and `import.meta.glob` too), in `new URL`, `path.join`, `path.resolve` and a
// text such as `${ROOT}/packages/aula`, and in a call of `node:fs`. It reads the value of the path: it
// knows `import.meta.url`, `import.meta.dirname`, the constants of the file, its functions that only
// return a path (`here("../aula/package.json")`), and `ROOT`, the name that each file gives to the root
// of the repository. A path with a variable in the place of the package (`packages/${name}`) goes into
// each package. A path to the root is free: a file there is in no package. The rule does not see a path
// that another function gets (`read("packages/aula/package.json")`).
//
// `aula/heading-has-level` (ADR 37): Kumo draws `<Text variant="heading">` as a `<span>`, which a screen reader does not
// find as a heading. The rule wants `as`, with the level of the heading in its page.
//
// `aula/no-own-text` (#2589): a page of the web app of aula-cloud has the language of the person, so its texts are in the catalogs
// (`packages/aula-cloud-client/src/ui-catalog/`). The rule reports a letter between the tags of JSX, and a string or a template
// that starts as a text does: a capital letter, then a small one. A string of a comparison (`got._tag === "Left"`) is no text.

import { existsSync, readFileSync } from "node:fs";
import path, { sep } from "node:path";
import { pathToFileURL } from "node:url";

interface Node {
  type: string;
  name?: string | null | undefined;
  operator?: string | null | undefined;
  value: unknown;
  optional?: boolean | null | undefined;
  start?: number | null | undefined;
  end?: number | null | undefined;
  range?: readonly [number, number] | null | undefined;
  comments?: readonly Node[] | null | undefined;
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
        name?: string | null | undefined;
        computed?: boolean | null | undefined;
        object?: Node | null | undefined;
        property?: Node | null | undefined;
      }
    | null
    | undefined;
  params?: readonly Node[] | null | undefined;
  computed?: boolean | null | undefined;
  object?: Node | null | undefined;
  property?: Node | null | undefined;
  returnType?: Node | null | undefined;
  init?: Node | null | undefined;
  children?: readonly Node[] | null | undefined;
  openingElement?: Node | null | undefined;
  attributes?: readonly Node[] | null | undefined;
  qualifier?: Node | null | undefined;
  declaration?: Node | null | undefined;
  declarations?: readonly Node[] | null | undefined;
  id?: Node | null | undefined;
  local?: Node | null | undefined;
  expression?: Node | null | undefined;
  extends?: readonly Node[] | null | undefined;
  parent?: Node | null | undefined;
  key?: Node | null | undefined;
  kind?: string | null | undefined;
  accessibility?: string | null | undefined;
  specifiers?: readonly Node[] | null | undefined;
  source?: Node | string | null | undefined;
  properties?: readonly Node[] | null | undefined;
  elements?: readonly (Node | null | undefined)[] | null | undefined;
  exported?: Node | null | undefined;
  typeName?: Node | null | undefined;
  typeArguments?: Node | null | undefined;
  typeParameters?: Node | null | undefined;
}

interface SourceCode {
  getAllComments?: (() => readonly Node[] | null | undefined) | null | undefined;
  getText?: ((node?: Node | null | undefined) => string) | null | undefined;
}

interface Context {
  readonly cwd: string;
  readonly filename: string;
  readonly options: readonly unknown[];
  readonly sourceCode?: SourceCode | null | undefined;
  report(problem: { node: Node; message: string }): void;
}

const MESSAGE =
  "do not catch: throw where the failure happens and let it go up, or return an Either that the caller branches on (AGENTS.md#errors)";

/** The files that may catch: the `files` option, paths from the workspace root. */
function allowed(context: Context): readonly string[] {
  const [first] = context.options;
  const files: unknown = typeof first === "object" && first != null ? Reflect.get(first, "files") : undefined;
  return Array.isArray(files) ? files.filter((f): f is string => typeof f === "string") : [];
}

interface AllowedEntry {
  readonly file: string;
  readonly name?: string | null | undefined;
}

/** The `files` entries, each a file or `<file>#<function>`. */
function allowedEntries(context: Context): readonly AllowedEntry[] {
  return allowed(context).map((entry) => {
    const hash = entry.indexOf("#");
    return hash < 0 ? { file: entry } : { file: entry.slice(0, hash), name: entry.slice(hash + 1) };
  });
}

/** The name of a key node (`embed`, `serveTasks`, `"name"`). */
function keyName(key: Node | null | undefined): string | null | undefined {
  if (key == null) return null;
  if (key.type === "Identifier" || key.type === "PrivateIdentifier") return key.name;
  if (key.type === "Literal" && typeof key.value === "string") return key.value;
  return null;
}

/** The name a function node declares or is bound to, including a class or object method. */
function functionNameOf(node: Node): string | null | undefined {
  if (node.type === "FunctionDeclaration") return node.id?.name;
  if (node.type === "FunctionExpression" || node.type === "ArrowFunctionExpression") {
    const parent = node.parent;
    if (parent == null) return null;
    if (parent.type === "VariableDeclarator" && parent.id?.type === "Identifier") return parent.id.name;
    if (parent.type === "MethodDefinition" || parent.type === "PropertyDefinition" || parent.type === "Property") {
      return keyName(parent.key);
    }
    if (parent.type === "AssignmentExpression") {
      if (parent.left?.type === "Identifier") return parent.left.name;
      if (parent.left?.type === "MemberExpression") return keyName(parent.left.property);
    }
    return null;
  }
  if (node.type === "MethodDefinition" || node.type === "PropertyDefinition" || node.type === "Property") {
    return keyName(node.key);
  }
  return null;
}

/** True when `name` names an enclosing function of `node`. */
function inFunction(node: Node, name: string): boolean {
  let current: Node | null | undefined = node;
  while (current != null) {
    if (functionNameOf(current) === name) return true;
    current = current.parent;
  }
  return false;
}

/** True when `node` is in a file or a function that the `files` option allows. */
function allowedNode(context: Context, entries: readonly AllowedEntry[], node: Node): boolean {
  const file = fromRoot(context);
  for (const entry of entries) {
    if (entry.file !== file) continue;
    if (entry.name == null || inFunction(node, entry.name)) return true;
  }
  return false;
}

/** True when `comment` disables `aula/no-catch` or `aula/no-swallow`. */
function disablesCatchRule(value: string): boolean {
  const trimmed = value.trim();
  const directive = /^(?:oxlint|eslint)-disable(?:-(?:next-)?line)?(?=\s|$)/u.exec(trimmed);
  if (directive == null) return false;
  const rest = trimmed.slice(directive[0].length);
  const rules = rest.split(/\s-{2,}\s/u)[0] ?? "";
  return /(?:^|[\s,])aula\/(?:no-catch|no-swallow)(?=$|[\s,])/u.test(rules);
}

/** The comments of a file: the source code's when oxlint gives it, else the program's. */
function commentsOf(context: Context, program: Node): readonly Node[] {
  const fromSource = context.sourceCode?.getAllComments?.();
  if (Array.isArray(fromSource)) return fromSource;
  const text = context.sourceCode?.getText?.();
  if (typeof text === "string") return commentsInText(text);
  return Array.isArray(program.comments) ? program.comments : [];
}

/** Comments of `text`, for a caller that gives source text and no comments. */
function commentsInText(text: string): readonly Node[] {
  const comments: Node[] = [];
  let index = 0;
  while (index < text.length) {
    const line = text.indexOf("//", index);
    const block = text.indexOf("/*", index);
    const starts = [line, block].filter((at) => at >= 0);
    if (starts.length === 0) break;
    const start = Math.min(...starts);
    if (start === line) {
      const endOfLine = text.indexOf("\n", start);
      const end = endOfLine < 0 ? text.length : endOfLine;
      comments.push({ type: "Line", value: text.slice(start + 2, end), start, end, range: [start, end] });
      index = end;
    } else {
      const close = text.indexOf("*/", start + 2);
      const end = close < 0 ? text.length : close + 2;
      comments.push({
        type: "Block",
        value: text.slice(start + 2, close < 0 ? text.length : close),
        start,
        end,
        range: [start, end],
      });
      index = end;
    }
  }
  return comments;
}

/** True when `node`'s `arguments[1]` is an object with a `cause` property. */
function hasCauseArgument(node: Node): boolean {
  const argument = node.arguments?.[1];
  if (argument?.type !== "ObjectExpression") return false;
  return (argument.properties ?? []).some((property) => {
    if (property.type !== "Property" && property.type !== "ObjectProperty") return false;
    const key = property.key;
    return key?.name === "cause" || key?.value === "cause";
  });
}

/** True when `node` sits in a catch clause or a rejection handler of `.catch` or `.then`. */
function inCatchOrRejectionHandler(node: Node): boolean {
  let current: Node | null | undefined = node.parent;
  while (current != null) {
    if (current.type === "CatchClause") return true;
    if (current.type === "ArrowFunctionExpression" || current.type === "FunctionExpression") {
      const call = current.parent;
      if (call?.type === "CallExpression") {
        const callee = call.callee;
        const property = callee?.type === "MemberExpression" ? callee.property : undefined;
        const args = call.arguments ?? [];
        if (property?.name === "catch" && args[0] === current) return true;
        if (property?.name === "then" && args[1] === current) return true;
      }
    }
    current = current.parent;
  }
  return false;
}

const SWALLOW = "do not swallow an error: handle it, or let it go up to the top-level handler (AGENTS.md#errors)";

const DISABLE_COMMENT =
  "do not disable aula/no-catch or aula/no-swallow: add the file or function to the files option of aula/no-catch instead (AGENTS.md#errors)";

const OWN_ERRORS = new Set(["Problems"]);

const OWN_ERROR_CHECK =
  "do not check aula's own errors with instanceof outside the top handler files: let the error go up, or return an Either (AGENTS.md#errors)";

const KEEP_CAUSE =
  "keep the cause: pass `{ cause }` to `new Error` in a catch clause or rejection handler (AGENTS.md#errors)";

const INLINE_IMPORT_TYPE =
  "use a module-level import type instead of an inline import type member expression: import the type at the top and name it there";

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

const ALIAS = "Avoid one-to-one type aliases. Use the original type name directly.";

/** True when `node` carries type parameters or type arguments. */
function hasTypeParameters(node: Node | null | undefined): boolean {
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

const NO_DEFAULT_PARAMETER = "Avoid default parameters. Make callers pass the argument explicitly instead.";
const NO_REACT_PROP_DEFAULT =
  "Avoid default values in React component props. Make callers pass the prop explicitly instead.";

/** The files whose parameters keep their defaults, paths from the workspace root: the `m`
 * surface rooted in `packages/aula/src/manim.ts` (the Manim CE API, written as Manim
 * writes it), including `engine.ts` with the restored public defaults (`paragraph`,
 * `alignOnBorder`). The rule does not check a listed file at all -- not even its private
 * helpers (the accepted tradeoff of an explicit list, instead of deriving the surface). */
const PUBLIC_DEFAULT_FILES: readonly string[] = [
  "packages/aula/src/animations.ts",
  "packages/aula/src/braces.ts",
  "packages/aula/src/colors.ts",
  "packages/aula/src/engine.ts",
  "packages/aula/src/geometry.ts",
  "packages/aula/src/graph.ts",
  "packages/aula/src/graphing.ts",
  "packages/aula/src/logo.ts",
  "packages/aula/src/mobjects.ts",
  "packages/aula/src/pointcloud.ts",
  "packages/aula/src/rates.ts",
  "packages/aula/src/tables.ts",
  "packages/aula/src/text-layouts.ts",
  "packages/aula/src/utils.ts",
  "packages/aula/src/vector-field.ts",
];

/** True when `value` is a node-shaped object (a pattern's `value` is a node, a literal's is not). */
function isNode(value: unknown): value is Node {
  return typeof value === "object" && value != null && "type" in value;
}

/** The alias name of a function node, as q's rule reads it: a declaration's own name, or the
 * name of the variable it is assigned to. */
function functionAliasName(node: Node): string | null | undefined {
  if (node.type === "FunctionDeclaration") return node.id?.name;
  if (node.parent?.type === "VariableDeclarator" && node.parent.id?.type === "Identifier") return node.parent.id.name;
  return null;
}

const RE_EXPORT = "Do not re-export from another module. Import directly from the source file instead.";
const BARREL =
  "Do not create barrel files. Import from the source module directly instead of forwarding through an index file.";

/** The module of the `m` namespace (`@beff/aula`'s `m`), always a public entry (#1468). */
const MANIM_ENTRY = "packages/aula/src/manim.ts";

/** Every string target of an `exports` field: a plain target, an array of targets, a subpath
 * map and conditional targets (`{ ".": { "types": …, "import": … } }`) all flatten to their
 * strings. */
function exportTargets(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap((target) => exportTargets(target));
  if (typeof value === "object" && value != null)
    return Object.values(value).flatMap((target) => exportTargets(target));
  return [];
}

const manifestCache = new Map<string, unknown>();

/** The fake manifests of a test (the `manifests` option, by package folder), or `undefined`
 * for a lint run, which reads the `package.json` files. */
function fakeManifests(context: Context): object | null | undefined {
  const [first] = context.options;
  if (typeof first !== "object" || first == null) return undefined;
  const manifests: unknown = Reflect.get(first, "manifests");
  return typeof manifests === "object" && manifests != null ? manifests : undefined;
}

/** The `package.json` of `folder` (paths from the workspace root, `""` for the root), or
 * `undefined` when the folder has none. In a test the manifests come from the option. */
function manifestAt(cwd: string, folder: string, fake: object | null | undefined): unknown {
  if (fake != null) return Reflect.get(fake, folder);
  const key = folder === "" ? cwd : `${cwd}/${folder}`;
  if (manifestCache.has(key)) return manifestCache.get(key);
  const file = `${key}/package.json`;
  const manifest: unknown = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined;
  manifestCache.set(key, manifest);
  return manifest;
}

/** True when `relative` (from the workspace root) is a public entry: `manim.ts`, or a file the
 * `exports` of the nearest enclosing `package.json` names. The nearest manifest wins, so a
 * package nested in another is its own package. */
function isEntryFile(relative: string, context: Context, fake: object | null | undefined): boolean {
  if (relative === MANIM_ENTRY) return true;
  const parts = relative.split("/").slice(0, -1);
  for (let length = parts.length; length >= 0; length -= 1) {
    const folder = parts.slice(0, length).join("/");
    const manifest = manifestAt(context.cwd, folder, fake);
    if (manifest == null) continue;
    const exported: unknown =
      typeof manifest === "object" && manifest != null ? Reflect.get(manifest, "exports") : undefined;
    const inside = folder === "" ? relative : relative.slice(folder.length + 1);
    return exportTargets(exported).some((target) => (target.startsWith("./") ? target.slice(2) : target) === inside);
  }
  return false;
}

const HEADING =
  'Give this heading `as` with its level in the page (as="h2"): with no `as`, Kumo draws a <span>, which is no heading for a screen reader (ADR 37)';

const OWN_TEXT =
  "A text of a page is in the catalogs of the languages (packages/aula-cloud-client/src/ui-catalog/): add it to each one, and use it from `strings`";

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

/** The part of a path that the rule `stay-in-package` does not know: the value of a variable. */
const UNKNOWN = "\0";

/** The child `key` of `node`, when it is one node. */
function childOf(node: Node | null | undefined, key: string): Node | null | undefined {
  const child: unknown = node == null ? undefined : Reflect.get(node, key);
  return isNode(child) ? child : undefined;
}

/** The children `key` of `node`, when they are a list of nodes. */
function childrenOf(node: Node | null | undefined, key: string): readonly Node[] {
  const children: unknown = node == null ? undefined : Reflect.get(node, key);
  return Array.isArray(children) ? children.filter(isNode) : [];
}

/** The name that `node` calls: `join` for `join(…)` and for `path.join(…)`. */
function calledName(node: Node): string | null | undefined {
  const callee = childOf(node, "callee");
  return callee?.type === "MemberExpression" ? keyName(childOf(callee, "property")) : callee?.name;
}

/** True when `node` is `import.meta`. */
const isImportMeta = (node: Node | null | undefined): boolean => node?.type === "MetaProperty";

/** The declaration of the constant `name` in the statement `statement`. */
function constantIn(statement: Node, name: string): Node | null | undefined {
  const declaration = statement.type === "ExportNamedDeclaration" ? childOf(statement, "declaration") : statement;
  if (declaration?.type !== "VariableDeclaration" || declaration.kind !== "const") return undefined;
  return childrenOf(declaration, "declarations").find((one) => childOf(one, "id")?.name === name);
}

/** The value of the constant that `node` names, or the function: `undefined` when a parameter or a loop gives the value,
 * or when another file has the constant. */
function constantOf(node: Node): Node | null | undefined {
  const name = node.name ?? "";
  for (let scope = node.parent; scope != null; scope = scope.parent) {
    if (childrenOf(scope, "params").some((param) => param.name === name)) return undefined;
    const loop = childOf(scope, "left") ?? childOf(scope, "init");
    if (loop?.type === "VariableDeclaration" && constantIn(loop, name) != null) return undefined;
    for (const statement of childrenOf(scope, "body")) {
      const found = constantIn(statement, name);
      if (found != null) return childOf(found, "init");
      if (statement.type === "FunctionDeclaration" && statement.id?.name === name) return statement;
    }
  }
  return undefined;
}

/** True when an import of the file of `node` gives the name of `node`. */
function isImported(node: Node): boolean {
  let program = node;
  while (program.parent != null) program = program.parent;
  return childrenOf(program, "body").some(
    (statement) =>
      statement.type === "ImportDeclaration" &&
      childrenOf(statement, "specifiers").some((one) => childOf(one, "local")?.name === node.name),
  );
}

/** A file URL as its path, and each other text as it is. */
const asPath = (value: string): string =>
  value.startsWith("file:") ? decodeURIComponent(new URL(value).pathname) : value;

/** `spec` from the URL or the path `base`, as a file URL. `UNKNOWN` when the base is not a file. */
function urlFrom(spec: string, base: string): string {
  if (spec.startsWith("file:")) return spec;
  const from = path.isAbsolute(base) ? pathToFileURL(base).href : base;
  return from.startsWith("file:") && URL.canParse(spec, from) ? new URL(spec, from).href : UNKNOWN;
}

/** The text that the expression `node` gives, with `UNKNOWN` for each part that the rule does not know. A file URL is
 * a text that starts with `file:`. */
function textOf(node: Node | null | undefined, context: Context): string {
  return textWith(node, context, new Map());
}

/** `textOf` in a function that gets the texts `given`, by the names of its parameters. */
function textWith(node: Node | null | undefined, context: Context, given: ReadonlyMap<string, string>): string {
  if (node == null) return UNKNOWN;
  const text = (child: Node | null | undefined): string => textWith(child, context, given);
  switch (node.type) {
    case "Literal": {
      return typeof node.value === "string" ? node.value : UNKNOWN;
    }
    case "TemplateLiteral": {
      const values = childrenOf(node, "expressions").map(text);
      return childrenOf(node, "quasis")
        .map((quasi, i) => {
          const { value } = quasi;
          const cooked: unknown = typeof value === "object" && value != null ? Reflect.get(value, "cooked") : "";
          return `${String(cooked)}${values[i] ?? ""}`;
        })
        .join("");
    }
    case "BinaryExpression": {
      return node.operator === "+" ? `${text(node.left)}${text(node.right)}` : UNKNOWN;
    }
    case "AwaitExpression": {
      return text(childOf(node, "argument"));
    }
    case "TSAsExpression":
    case "TSSatisfiesExpression":
    case "TSNonNullExpression":
    case "ParenthesizedExpression": {
      return text(childOf(node, "expression"));
    }
    case "Identifier": {
      const constant = constantOf(node);
      if (constant != null) return text(constant);
      const argument = given.get(node.name ?? "");
      if (argument != null) return argument;
      return node.name === "ROOT" && isImported(node) ? context.cwd : UNKNOWN;
    }
    case "MemberExpression": {
      const name = keyName(childOf(node, "property"));
      if (isImportMeta(childOf(node, "object"))) {
        if (name === "url") return pathToFileURL(context.filename).href;
        if (name === "filename") return context.filename;
        return name === "dirname" ? path.dirname(context.filename) : UNKNOWN;
      }
      const value = text(childOf(node, "object"));
      return value.startsWith("file:") && (name === "href" || name === "pathname") ? value : UNKNOWN;
    }
    case "NewExpression": {
      const [spec, base] = childrenOf(node, "arguments").map(text);
      return calledName(node) === "URL" ? urlFrom(spec ?? UNKNOWN, base ?? UNKNOWN) : UNKNOWN;
    }
    case "CallExpression": {
      const [first = UNKNOWN, ...rest] = childrenOf(node, "arguments").map(text);
      switch (calledName(node)) {
        case "fileURLToPath":
        case "String":
        case "normalize": {
          return asPath(first);
        }
        case "dirname": {
          return path.dirname(asPath(first));
        }
        // A path from an unknown folder, for example a temporary one, stays unknown.
        case "join": {
          return first.startsWith(UNKNOWN) ? UNKNOWN : path.join(asPath(first), ...rest.map(asPath));
        }
        case "resolve": {
          if (isImportMeta(childOf(childOf(node, "callee"), "object"))) {
            return first.startsWith(".") ? urlFrom(first, context.filename) : UNKNOWN;
          }
          const parts = [first, ...rest].map(asPath);
          const last = parts.findLastIndex((part) => path.isAbsolute(part));
          return last < 0 ? UNKNOWN : path.resolve(...parts.slice(last));
        }
        default: {
          // A function of the file that only returns a path: `const here = (file) => join(import.meta.dirname, file)`.
          const callee = childOf(node, "callee");
          const called = callee?.type === "Identifier" ? constantOf(callee) : undefined;
          const params = called == null ? undefined : simpleParamNames(called);
          if (called == null || params == null || given.size > 0) return UNKNOWN;
          const values = new Map(params.map((name, i) => [name, [first, ...rest][i] ?? UNKNOWN]));
          return values.size === 0 ? UNKNOWN : textWith(onlyReturned(called), context, values);
        }
      }
    }
    default: {
      return UNKNOWN;
    }
  }
}

/** The folder of the package or of the crate that has the path `file` (from the root of the repository), or `undefined`
 * for a file at the root. `packages/*` is the folder of each package, for a path with a part that the rule does not
 * know. */
function packageFolder(file: string, cwd: string): string | null | undefined {
  const [top = "", name] = file.split("/");
  if (top === "examples" || top === "fixtures") return top;
  if (!["packages", "crates", "projects"].includes(top) || name == null || name === "") return undefined;
  if (name.includes(UNKNOWN) || name.includes("*")) return `${top}/*`;
  const folder = `${top}/${name}`;
  return existsSync(path.join(cwd, folder)) ? folder : undefined;
}

/** What to do about a path into the package or the crate `folder`. */
function stayInPackage(folder: string, context: Context): string {
  const manifest = manifestAt(context.cwd, folder, null);
  const name: unknown = typeof manifest === "object" && manifest != null ? Reflect.get(manifest, "name") : undefined;
  if (typeof name !== "string") {
    return `this path leaves its package and goes into ${folder}: a package uses another one only by its name. Move the file to the package that uses it, or let a package export it (#3920)`;
  }
  return `this path leaves its package and goes into ${folder}: use the name of the package. Add the file to the "exports" of ${folder}/package.json and "${name}" to the dependencies of this package. Then import "${name}/…", or find a file that is not code with import.meta.resolve("${name}/…") (#3920)`;
}

/** A function of `node:fs` that takes a path. */
const FILE_CALL =
  /^(?:access|appendFile|chmod|copyFile|cp|createReadStream|createWriteStream|exists|glob|link|lstat|mkdir|open|openAsBlob|opendir|readFile|readdir|readlink|realpath|rename|rm|rmdir|stat|symlink|truncate|unlink|utimes|watch|writeFile)(?:Sync)?$/;

/** True for a path with no folder before it (`packages/aula/package.json`), whose start the rule knows. */
const isRelative = (value: string): boolean =>
  value !== "" && !value.startsWith(UNKNOWN) && !value.startsWith("file:") && !path.isAbsolute(value);

const plugin = {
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
        const entries = allowedEntries(context);
        const check = (node: Node, at: Node) => {
          if (!allowedNode(context, entries, node)) context.report({ node: at, message: MESSAGE });
        };
        return {
          Program: (node: Node) => {
            for (const comment of commentsOf(context, node)) {
              if (typeof comment.value === "string" && disablesCatchRule(comment.value)) {
                context.report({ node: comment, message: DISABLE_COMMENT });
              }
            }
          },
          CatchClause: (node: Node) => {
            check(node, node);
          },
          CallExpression: (node: Node) => {
            const callee = node.callee;
            const property = callee?.type === "MemberExpression" ? callee.property : undefined;
            if (property == null) return;
            // At the name: the place of the `.catch(` or `.then(` of a chain.
            if (property.name === "catch") check(node, property);
            if (property.name === "then" && (node.arguments?.length ?? 0) >= 2) {
              check(node, property);
            }
            if (property.name === "allSettled" && callee?.object?.name === "Promise") {
              check(node, property);
            }
          },
        };
      },
    },
    "no-own-error-check": {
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
        const entries = allowedEntries(context);
        return {
          BinaryExpression: (node: Node) => {
            if (node.operator !== "instanceof") return;
            const right = node.right;
            if (right?.type !== "Identifier" || typeof right.name !== "string" || !OWN_ERRORS.has(right.name)) return;
            if (allowedNode(context, entries, node)) return;
            context.report({ node, message: OWN_ERROR_CHECK });
          },
        };
      },
    },
    "heading-has-level": {
      create: (context: Context) => ({
        JSXOpeningElement: (node: Node) => {
          if (Reflect.get(Object(node.name), "name") !== "Text") return;
          const valueOf = (name: string): Node | null | undefined => {
            const value = node.attributes?.find((each) => Reflect.get(Object(each.name), "name") === name)?.value;
            return isNode(value) ? value : null;
          };
          const variant = valueOf("variant");
          const text = variant?.type === "JSXExpressionContainer" ? variant.expression : variant;
          if (text?.value !== "heading" || valueOf("as") != null) return;
          context.report({ node, message: HEADING });
        },
      }),
    },
    "no-own-text": {
      create: (context: Context) => {
        const COMPARES = new Set(["===", "!==", "==", "!="]);
        /** Nobody reads a string of a type or of a comparison. */
        const isNoText = ({ parent }: Node): boolean =>
          parent?.type === "TSLiteralType" ||
          (parent?.type === "BinaryExpression" && COMPARES.has(String(parent.operator)));
        const report = (node: Node, text: unknown, form: RegExp): void => {
          if (typeof text === "string" && form.test(text) && !isNoText(node))
            context.report({ node, message: OWN_TEXT });
        };
        const START = /^\s*\p{Lu}\p{Ll}/u;
        return {
          JSXText: (node: Node) => report(node, node.value, /\p{L}/u),
          Literal: (node: Node) => report(node, node.value, START),
          TemplateLiteral: (node: Node) => report(node, context.sourceCode?.getText?.(node).slice(1), START),
        };
      },
    },
    "keep-cause": {
      create: (context: Context) => ({
        NewExpression: (node: Node) => {
          if (node.callee?.type !== "Identifier" || node.callee.name !== "Error") return;
          if (hasCauseArgument(node) || !inCatchOrRejectionHandler(node)) return;
          context.report({ node, message: KEEP_CAUSE });
        },
      }),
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
    "no-inline-import-type": {
      create: (context: Context) => ({
        TSImportType: (node: Node) => {
          if (node.qualifier == null) return;
          context.report({ node, message: INLINE_IMPORT_TYPE });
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
        const noteExported = (node: Node | null | undefined): void => {
          if (node?.name != null) exported.add(node.name);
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
            const members = body != null && "type" in body ? body.body : undefined;
            if (
              node.typeParameters != null ||
              !Array.isArray(members) ||
              members.length !== 0 ||
              (node.extends?.length ?? 0) !== 1 ||
              heritage == null ||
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
    "no-default-parameters": {
      create: (context: Context) => {
        const file = context.filename.startsWith(`${context.cwd}/`)
          ? context.filename.slice(context.cwd.length + 1)
          : context.filename;
        if (PUBLIC_DEFAULT_FILES.includes(file.split(sep).join("/"))) return {};
        const isReactSourceFile = /\.(?:jsx|tsx)$/.test(file);
        const checkPatternForReactPropDefaults = (pattern: Node): void => {
          if (pattern.type === "AssignmentPattern") {
            context.report({ node: pattern, message: NO_REACT_PROP_DEFAULT });
            return;
          }
          if (pattern.type === "ObjectPattern") {
            for (const property of pattern.properties ?? []) {
              if (property.type === "Property" && isNode(property.value)) {
                checkPatternForReactPropDefaults(property.value);
              }
              if (property.type === "RestElement" && property.argument != null) {
                checkPatternForReactPropDefaults(property.argument);
              }
            }
            return;
          }
          if (pattern.type === "ArrayPattern") {
            for (const element of pattern.elements ?? []) {
              if (element != null) checkPatternForReactPropDefaults(element);
            }
            return;
          }
          if (pattern.type === "RestElement" && pattern.argument != null) {
            checkPatternForReactPropDefaults(pattern.argument);
          }
        };
        const checkFunction = (node: Node): void => {
          for (const param of node.params ?? []) {
            if (param.type !== "AssignmentPattern") continue;
            context.report({ node: param, message: NO_DEFAULT_PARAMETER });
          }
          const functionName = functionAliasName(node);
          const firstParam = (node.params ?? [])[0];
          if (
            isReactSourceFile &&
            functionName != null &&
            /^[A-Z]/.test(functionName) &&
            firstParam?.type === "ObjectPattern"
          ) {
            checkPatternForReactPropDefaults(firstParam);
          }
        };
        return {
          ArrowFunctionExpression: checkFunction,
          FunctionDeclaration: checkFunction,
          FunctionExpression: checkFunction,
        };
      },
    },
    "no-re-export": {
      create: (context: Context) => {
        const file = context.filename.startsWith(`${context.cwd}/`)
          ? context.filename.slice(context.cwd.length + 1)
          : context.filename;
        if (isEntryFile(file, context, fakeManifests(context))) return {};
        const importedBindings = new Set<string>();
        let hasExport = false;
        const forwarded = (expression: Node | null | undefined): boolean => {
          if (expression == null) return false;
          if (expression.type === "Identifier") return importedBindings.has(expression.name ?? "");
          if (expression.type === "MemberExpression" && !expression.computed) {
            return (
              expression.object?.type === "Identifier" &&
              importedBindings.has(expression.object.name ?? "") &&
              expression.property?.type === "Identifier"
            );
          }
          return false;
        };
        const isBarrelProgram = (program: Node): boolean => {
          const body = program.body == null || "type" in program.body ? [] : program.body;
          for (const statement of body) {
            switch (statement.type) {
              case "ImportDeclaration": {
                for (const specifier of statement.specifiers ?? []) {
                  if (specifier.local?.name != null) importedBindings.add(specifier.local.name);
                }
                break;
              }
              case "ExportNamedDeclaration": {
                hasExport = true;
                if (statement.declaration != null) return false;
                if (statement.source != null) continue;
                for (const specifier of statement.specifiers ?? []) {
                  if (specifier.local?.name == null || !importedBindings.has(specifier.local.name)) return false;
                }
                break;
              }
              case "ExportAllDeclaration": {
                hasExport = true;
                break;
              }
              case "EmptyStatement": {
                break;
              }
              default: {
                return false;
              }
            }
          }
          return hasExport;
        };
        return {
          // Tracked here as well as in the program walk: the visitors do not promise the
          // program runs before its statements.
          ImportDeclaration: (node: Node) => {
            for (const specifier of node.specifiers ?? []) {
              if (specifier.local?.name != null) importedBindings.add(specifier.local.name);
            }
          },
          ExportAllDeclaration: (node: Node) => {
            context.report({ node, message: RE_EXPORT });
          },
          ExportNamedDeclaration: (node: Node) => {
            if (node.source != null) {
              context.report({ node, message: RE_EXPORT });
            }
            if (node.source == null && node.declaration == null) {
              for (const specifier of node.specifiers ?? []) {
                if (specifier.local?.name != null && importedBindings.has(specifier.local.name)) {
                  context.report({ node: specifier, message: RE_EXPORT });
                }
              }
            }
            if (node.declaration?.type === "VariableDeclaration") {
              for (const declaration of node.declaration.declarations ?? []) {
                if (declaration.id?.type === "Identifier" && declaration.init != null && forwarded(declaration.init)) {
                  context.report({ node: declaration, message: RE_EXPORT });
                }
              }
            }
          },
          Program: (node: Node) => {
            if (isBarrelProgram(node)) context.report({ node, message: BARREL });
          },
        };
      },
    },
    "stay-in-package": {
      create: (context: Context) => {
        const own = packageFolder(fromRoot(context), context.cwd);
        if (own == null) return {};
        /** The other package that has `value`, a path or a file URL. */
        const other = (value: string): string | null | undefined => {
          const file = asPath(value);
          if (!path.isAbsolute(file)) return undefined;
          const folder = packageFolder(path.relative(context.cwd, path.normalize(file)), context.cwd);
          return folder === own ? undefined : folder;
        };
        const report = (node: Node, folder: string | null | undefined): void => {
          if (folder != null) context.report({ node, message: stayInPackage(folder, context) });
        };
        const checkSource = (node: Node | null | undefined): void => {
          const spec = textOf(node, context).replace(/^!/, "");
          if (node == null || !(spec.startsWith(".") || path.isAbsolute(spec))) return;
          report(node, other(path.resolve(path.dirname(context.filename), spec)));
        };
        const checkImport = (node: Node): void => {
          checkSource(childOf(node, "source"));
        };
        // A path is reported where it goes into the package, and not again where more is added to it.
        const checkPath = (node: Node, parts: readonly Node[]): void => {
          const value = textOf(node, context);
          // A path with no folder before it (`path.join("packages", "aula")`) is from the root.
          const folder = other(isRelative(value) ? path.join(context.cwd, value) : value);
          if (parts.every((part) => other(textOf(part, context)) !== folder)) report(node, folder);
        };
        const checkFileCall = (args: readonly Node[]): void => {
          // `cp` and `rename` take two paths.
          for (const arg of args.slice(0, 2)) {
            const value = textOf(arg, context);
            if (!isRelative(value)) continue;
            // A script runs at the root or in the folder of its package.
            report(arg, other(path.join(context.cwd, value)) ?? other(path.join(context.cwd, own, value)));
          }
        };
        return {
          ImportDeclaration: checkImport,
          ExportNamedDeclaration: checkImport,
          ExportAllDeclaration: checkImport,
          ImportExpression: checkImport,
          TSImportType: checkImport,
          NewExpression: (node: Node) => {
            if (calledName(node) === "URL") checkPath(node, childrenOf(node, "arguments"));
          },
          CallExpression: (node: Node) => {
            const name = calledName(node) ?? "";
            const args = childrenOf(node, "arguments");
            const [first] = args;
            const object = childOf(childOf(node, "callee"), "object");
            if (name === "require" || (name === "resolve" && (isImportMeta(object) || object?.name === "require"))) {
              checkSource(first);
            } else if (name === "glob" && isImportMeta(object)) {
              const globs = first?.type === "ArrayExpression" ? childrenOf(first, "elements") : [first];
              for (const one of globs) checkSource(one);
            } else if (name === "join" || name === "resolve") {
              checkPath(node, args);
            } else if (FILE_CALL.test(name)) {
              checkFileCall(args);
            } else if (path.isAbsolute(asPath(textOf(node, context)))) {
              checkPath(node, args);
            }
          },
          TemplateLiteral: (node: Node) => {
            if (path.isAbsolute(asPath(textOf(node, context)))) checkPath(node, childrenOf(node, "expressions"));
          },
          BinaryExpression: (node: Node) => {
            if (node.operator !== "+" || !path.isAbsolute(asPath(textOf(node, context)))) return;
            checkPath(node, [node.left, node.right].filter(isNode));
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
export default plugin;
