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
// exported alias or interface (its name is the API of its module — in `m`, `Mobject` is the
// Manim name for what the class `MobjectClass` makes), and the index file of a package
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
// `.tsx` file), and only those nested forms. The one exemption is the Manim CE API that `m`
// exports, which stays as Manim writes it (`Circle(radius = 1, ...)`): given the surface rooted
// in `packages/aula-core/src/manim.ts` (its named re-exports and `export *` targets, followed
// transitively), a function that the current file exports under a name in that surface -- or,
// in an `export *` file, any locally exported function -- is exempt, as are the constructor
// and the public methods of an exported class of the surface. Private helpers in the same
// files, and exported functions outside the surface, are not exempt.

// `aula/no-re-export` (#1468, ported from q's `no-re-export`): a module that re-exports what
// another module defines hides where a name comes from, and gives one name two import paths.
// Only a package's public entry may re-export: the files named by the `exports` of its
// `package.json`, and `packages/aula-core/src/manim.ts`, the module of the `m` namespace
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

import { existsSync, readFileSync } from "node:fs";
import { dirname, relative as pathRelative, resolve, sep } from "node:path";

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

/** One `export ... from "..."` of a file of the `m` surface: a star target, or the source
 * names a named re-export carries out of the target. */
interface ExportTarget {
  readonly source: string;
  readonly star: boolean;
  readonly names: readonly string[];
  readonly typeNames: readonly string[];
  readonly typeOnly: boolean;
}

/** The names of one export list, split into values and `type` entries. */
function listNames(list: string): { names: string[]; typeNames: string[] } {
  const names: string[] = [];
  const typeNames: string[] = [];
  for (const entry of list.split(",")) {
    const trimmed = entry.trim();
    if (trimmed === "") continue;
    const isType = trimmed.startsWith("type ");
    const sourceName = (isType ? trimmed.slice("type ".length) : trimmed).split(/\s+as\s+/)[0]?.trim();
    if (sourceName == null || sourceName === "") continue;
    (isType ? typeNames : names).push(sourceName);
  }
  return { names, typeNames };
}

/** The `export ... from` statements of `text`, value and type-only. */
function surfaceExportTargets(text: string): readonly ExportTarget[] {
  const targets: ExportTarget[] = [];
  const named = /export\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/g;
  let match: RegExpExecArray | null | undefined = named.exec(text);
  while (match != null) {
    const { names, typeNames } = listNames(match[1] ?? "");
    targets.push({ source: match[2] ?? "", star: false, names, typeNames, typeOnly: false });
    match = named.exec(text);
  }
  const typed = /export\s+type\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/g;
  match = typed.exec(text);
  while (match != null) {
    const { names, typeNames } = listNames(match[1] ?? "");
    targets.push({
      source: match[2] ?? "",
      star: false,
      names: [],
      typeNames: [...names, ...typeNames],
      typeOnly: true,
    });
    match = typed.exec(text);
  }
  const star = /export\s*\*\s*from\s*["']([^"']+)["']/g;
  match = star.exec(text);
  while (match != null) {
    targets.push({ source: match[1] ?? "", star: true, names: [], typeNames: [], typeOnly: false });
    match = star.exec(text);
  }
  return targets;
}

/** What the `m` surface takes from one file: every local export (`star`), or the named ones. */
interface SurfaceEntry {
  star: boolean;
  readonly names: Set<string>;
}

const surfaceCache = new Map<string, ReadonlyMap<string, SurfaceEntry>>();

/**
 * The `m` surface rooted in `packages/aula-core/src/manim.ts` under `cwd`: the files it
 * re-exports from (named lists and `export *` targets), followed transitively through their
 * own `export ... from` statements, keyed by the path from `cwd`. A missing root (a lint of
 * some other tree) yields an empty surface, so nothing is exempt.
 */
function manimSurface(cwd: string): ReadonlyMap<string, SurfaceEntry> {
  const cached = surfaceCache.get(cwd);
  if (cached != null) return cached;
  const surface = new Map<string, SurfaceEntry>();
  const typeNamesOf = new Map<string, Set<string>>();
  const root = resolve(cwd, "packages/aula-core/src/manim.ts");
  const queue: string[] = [root];
  const visited = new Set<string>();
  while (queue.length > 0) {
    const file = queue.pop() ?? root;
    if (visited.has(file)) continue;
    visited.add(file);
    if (!existsSync(file)) continue;
    for (const target of surfaceExportTargets(readFileSync(file, "utf8"))) {
      if (!target.source.endsWith(".ts")) continue;
      const resolved = resolve(dirname(file), target.source);
      const key = pathRelative(cwd, resolved).split(sep).join("/");
      if (target.typeOnly) {
        const pending = typeNamesOf.get(key) ?? new Set<string>();
        for (const name of target.typeNames) pending.add(name);
        typeNamesOf.set(key, pending);
        continue;
      }
      const entry = surface.get(key) ?? { star: false, names: new Set<string>() };
      if (target.star) entry.star = true;
      for (const name of target.names) entry.names.add(name);
      for (const name of target.typeNames) entry.names.add(name);
      surface.set(key, entry);
      queue.push(resolved);
    }
  }
  // A type the surface exports is a name of the surface too (a class exported as a type here
  // is a value there through its instances), but only for a file the surface already takes
  // values from.
  for (const [key, pending] of typeNamesOf) {
    const entry = surface.get(key);
    if (entry == null) continue;
    for (const name of pending) entry.names.add(name);
  }
  surfaceCache.set(cwd, surface);
  return surface;
}

/** The identifier a class alias expression is built on: the class itself, or a `Proxy` of it,
 * under any `as` / `satisfies` wrappers. */
function rootIdentifier(init: Node | null | undefined): string | null | undefined {
  let current = init;
  while (current?.type === "TSAsExpression" || current?.type === "TSSatisfiesExpression") {
    current = current.expression;
  }
  if (current?.type === "Identifier") return current.name;
  if (current?.type === "NewExpression" && current.callee?.type === "Identifier" && current.callee.name === "Proxy") {
    const first = (current.arguments ?? [])[0];
    return rootIdentifier(first);
  }
  return null;
}

/**
 * The bindings the program itself exports (its exported declarations and its local export
 * list), and the aliases onto them: a local name -> the exported names that bind it (an
 * export list entry `Local as Exported`, an exported type alias `export type Exported =
 * Local`, or an exported const built on `Local`). A class bound by an exported alias is an
 * exported class under its declared name (`MobjectClass` as `m.Mobject`).
 */
function collectBindings(body: readonly Node[]): {
  exported: ReadonlySet<string>;
  aliases: ReadonlyMap<string, ReadonlySet<string>>;
} {
  const exported = new Set<string>();
  const aliases = new Map<string, Set<string>>();
  const addAlias = (local: string | null | undefined, exportedName: string | null | undefined): void => {
    if (local == null || exportedName == null) return;
    const set = aliases.get(local) ?? new Set<string>();
    set.add(exportedName);
    aliases.set(local, set);
  };
  const addDeclaration = (declaration: Node | null | undefined): void => {
    if (declaration == null) return;
    if (declaration.type === "VariableDeclaration") {
      for (const declarator of declaration.declarations ?? []) {
        if (declarator.id?.type === "Identifier" && declarator.id.name != null) exported.add(declarator.id.name);
      }
      return;
    }
    if (declaration.type === "TSTypeAliasDeclaration" && declaration.id?.name != null) {
      exported.add(declaration.id.name);
      addAlias(declaration.typeAnnotation?.typeName?.name, declaration.id.name);
      return;
    }
    if (declaration.id?.type === "Identifier" && declaration.id.name != null) exported.add(declaration.id.name);
  };
  for (const statement of body) {
    if (statement.type === "ExportNamedDeclaration") {
      addDeclaration(statement.declaration);
      if (statement.source == null) {
        for (const specifier of statement.specifiers ?? []) {
          if (specifier.local?.name != null) {
            exported.add(specifier.local.name);
            addAlias(specifier.local.name, specifier.exported?.name);
          }
        }
      }
    }
    if (statement.type === "ExportDefaultDeclaration") addDeclaration(statement.declaration);
    const declaration =
      statement.type === "VariableDeclaration"
        ? statement
        : statement.type === "ExportNamedDeclaration" && statement.declaration?.type === "VariableDeclaration"
          ? statement.declaration
          : null;
    for (const declarator of declaration?.declarations ?? []) {
      if (declarator.id?.type === "Identifier") addAlias(rootIdentifier(declarator.init), declarator.id.name);
    }
  }
  return { exported, aliases };
}

/** True when `value` is a node-shaped object (a pattern's `value` is a node, a literal's is not). */
function isNode(value: unknown): value is Node {
  return typeof value === "object" && value != null && "type" in value;
}

/** True when a class member holder (`MethodDefinition` or `PropertyDefinition`) is public:
 * no private/protected accessibility, and no `#private` key. */
function isPublicMember(holder: Node): boolean {
  if (holder.accessibility === "private" || holder.accessibility === "protected") return false;
  const key = holder.key;
  return key?.type !== "PrivateIdentifier" && !(key?.name?.startsWith("#") ?? false);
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
const MANIM_ENTRY = "packages/aula-core/src/manim.ts";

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
  const path = `${key}/package.json`;
  const manifest: unknown = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : undefined;
  manifestCache.set(key, manifest);
  return manifest;
}

/** True when `relative` (from the workspace root) is a public entry: `manim.ts`, or a file the
 * `exports` of the nearest enclosing `package.json` names. The nearest manifest wins, so a
 * package nested in another (a kit in `examples/`) is its own package. */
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
        if (allowed(context).includes(fromRoot(context))) return {};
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
        const entry = manimSurface(context.cwd).get(file.split(sep).join("/"));
        const isReactSourceFile = /\.(?:jsx|tsx)$/.test(file);
        let exported: ReadonlySet<string> = new Set<string>();
        let aliases: ReadonlyMap<string, ReadonlySet<string>> = new Map<string, ReadonlySet<string>>();
        // True when `name` is one the `m` surface takes from this file (any name of an
        // `export *` file, or a named one); an unnamed export needs a star file.
        const inSurface = (name: string | null | undefined): boolean =>
          entry != null && (entry.star || (name != null && entry.names.has(name)));
        // True when a local binding is exported under a name of the surface, itself or by alias.
        const bindingInSurface = (name: string | null | undefined): boolean => {
          if (name == null) return inSurface(null);
          if (exported.has(name) && inSurface(name)) return true;
          // An alias in the map is a name this file exports the binding under, so its being
          // in the surface is enough (the local name, not the alias, is in `exported`).
          for (const alias of aliases.get(name) ?? []) {
            if (inSurface(alias)) return true;
          }
          return false;
        };
        const classInSurface = (classNode: Node): boolean => {
          if (classNode.type === "ClassDeclaration") {
            return bindingInSurface(classNode.id?.name);
          }
          const declarator = classNode.parent;
          const name = declarator?.type === "VariableDeclarator" ? declarator.id?.name : undefined;
          return bindingInSurface(name);
        };
        // The Manim CE exemption: an exported function of the surface, or the constructor or a
        // public method of an exported class of the surface. Nothing else is exempt.
        const isExempt = (node: Node): boolean => {
          const holder = node.parent;
          if (holder?.type === "MethodDefinition" || holder?.type === "PropertyDefinition") {
            if (!isPublicMember(holder)) return false;
            const classNode = holder.parent?.parent;
            return (
              classNode != null &&
              (classNode.type === "ClassDeclaration" || classNode.type === "ClassExpression") &&
              classInSurface(classNode)
            );
          }
          if (node.type === "FunctionDeclaration") {
            const name = node.id?.name;
            return (
              bindingInSurface(name) ||
              ((holder?.type === "ExportNamedDeclaration" || holder?.type === "ExportDefaultDeclaration") &&
                inSurface(name))
            );
          }
          if (holder?.type === "VariableDeclarator" && holder.id?.type === "Identifier") {
            return bindingInSurface(holder.id.name);
          }
          // A public static assigned to an exported binding of the surface (`ManimColor.fromRgb = ...`).
          if (
            (holder?.type === "AssignmentExpression" || holder?.type === "BinaryExpression") &&
            holder.left?.type === "MemberExpression" &&
            holder.left.object?.type === "Identifier" &&
            holder.left.property?.type !== "PrivateIdentifier" &&
            holder.left.property?.name?.startsWith("#") !== true
          ) {
            return bindingInSurface(holder.left.object.name);
          }
          // The callable of an exported const built with `Object.assign` (`export const RGBA = Object.assign((value, alpha = 1) => ..., ...)`).
          if (
            holder?.type === "CallExpression" &&
            holder.callee?.type === "MemberExpression" &&
            holder.callee.object?.type === "Identifier" &&
            holder.callee.object.name === "Object" &&
            holder.callee.property?.name === "assign" &&
            (holder.arguments ?? [])[0] === node
          ) {
            const declarator = holder.parent;
            const name = declarator?.type === "VariableDeclarator" ? declarator.id?.name : undefined;
            return bindingInSurface(name);
          }
          // A function returned directly by an exempt function: its parameters are part of that
          // function's declared return signature.
          if (holder?.type === "ReturnStatement") {
            const outer = holder.parent?.parent;
            return outer != null && isExempt(outer);
          }
          return false;
        };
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
          if (isExempt(node)) return;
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
          Program: (node: Node) => {
            const bindings = collectBindings(Array.isArray(node.body) ? node.body : []);
            exported = bindings.exported;
            aliases = bindings.aliases;
          },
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
