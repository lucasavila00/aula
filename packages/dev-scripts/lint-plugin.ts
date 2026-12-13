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

//
// `aula/no-inline-iife`: an inline IIFE (`(() => ...)()`, `(function () {...})()`) hides the
// helper it calls at its use site: declare a named helper function and call it there instead.
// An IIFE inside a JSX expression container is not reported.

import { existsSync, readFileSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";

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
  callee?: { type: string; name?: string | null | undefined; object?: Node | null | undefined; property?: Node | null | undefined } | null | undefined;
  params?: readonly Node[] | null | undefined;
  parent?: Node | null | undefined;
  id?: Node | null | undefined;
  key?: Node | null | undefined;
  kind?: string | null | undefined;
  accessibility?: string | null | undefined;
  declarations?: readonly Node[] | null | undefined;
  declaration?: Node | null | undefined;
  specifiers?: readonly Node[] | null | undefined;
  local?: Node | null | undefined;
  source?: Node | string | null | undefined;
  properties?: readonly Node[] | null | undefined;
  elements?: readonly (Node | null | undefined)[] | null | undefined;
  exported?: Node | null | undefined;
  init?: Node | null | undefined;
  typeName?: Node | null | undefined;
  expression?: Node | null | undefined;
  object?: Node | null | undefined;
  property?: Node | null | undefined;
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

const NO_DEFAULT_PARAMETER =
  "Avoid default parameters. Make callers pass the argument explicitly instead.";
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
function exportTargets(text: string): readonly ExportTarget[] {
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
    targets.push({ source: match[2] ?? "", star: false, names: [], typeNames: [...names, ...typeNames], typeOnly: true });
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
    for (const target of exportTargets(readFileSync(file, "utf8"))) {
      if (!target.source.endsWith(".ts")) continue;
      const resolved = resolve(dirname(file), target.source);
      const key = relative(cwd, resolved).split(sep).join("/");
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
          for (const alias of aliases.get(name) ?? []) {
            if (exported.has(alias) && inSurface(alias)) return true;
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
  },
};
