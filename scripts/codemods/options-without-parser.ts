// Codemod for lonim#29: `m.options` is removed. TypeScript checks the options of a component.
//
//   node scripts/codemods/options-without-parser.ts <file or folder> ...
//
// Run it from a lonim checkout (it uses that checkout's `typescript`) on your kits, chapter
// modules and tests. It changes, in each .ts file that imports `m` from "@beff/lonim":
//
// - each `m.options(name, given, defaults, parser)` to `{ ...defaults, ...given }`;
// - each type `m.Plain<X>` to `X`.
//
// It does not delete your parsers module, your number formats (such as `FiniteNumber`) or your
// Beff setup: the changeset lists those steps.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const MODULE = "@beff/lonim";

interface Edit {
  start: number;
  end: number;
  text: string;
}

function apply(text: string, edits: Edit[]): string {
  const sorted = edits.toSorted((a, b) => b.start - a.start);
  let out = text;
  let last = Number.POSITIVE_INFINITY;
  for (const e of sorted) {
    if (e.end > last) continue; // an overlapping edit: the outer one wins
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
    last = e.start;
  }
  return out;
}

function walk(node: ts.Node, f: (n: ts.Node) => void): void {
  f(node);
  node.forEachChild((c) => {
    walk(c, f);
  });
}

/** The local names of `m` in the "@beff/lonim" imports. */
function mNames(sf: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier)) continue;
    if (st.moduleSpecifier.text !== MODULE) continue;
    const bindings = st.importClause?.namedBindings;
    if (bindings === undefined || !ts.isNamedImports(bindings)) continue;
    for (const el of bindings.elements) {
      if ((el.propertyName ?? el.name).text === "m") names.add(el.name.text);
    }
  }
  return names;
}

function isMember(n: ts.Node, ms: Set<string>, member: string): boolean {
  if (ts.isPropertyAccessExpression(n)) {
    return ts.isIdentifier(n.expression) && ms.has(n.expression.text) && n.name.text === member;
  }
  if (ts.isQualifiedName(n)) return ts.isIdentifier(n.left) && ms.has(n.left.text) && n.right.text === member;
  return false;
}

/** One pass: the outermost `m.Plain<X>` of a nest is unwrapped, so the caller repeats it. */
function rewrite(file: string, text: string): string {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const ms = mNames(sf);
  if (ms.size === 0) return text;
  const edits: Edit[] = [];
  walk(sf, (n) => {
    if (ts.isCallExpression(n) && isMember(n.expression, ms, "options") && n.arguments.length >= 3) {
      const [, given, defaults] = n.arguments;
      if (given !== undefined && defaults !== undefined) {
        const text = `{ ...${defaults.getText(sf)}, ...${given.getText(sf)} }`;
        edits.push({ start: n.getStart(sf), end: n.end, text });
      }
    }
    if (ts.isTypeReferenceNode(n) && isMember(n.typeName, ms, "Plain") && n.typeArguments?.length === 1) {
      const [inner] = n.typeArguments;
      if (inner !== undefined) edits.push({ start: n.getStart(sf), end: n.end, text: inner.getText(sf) });
    }
  });
  return apply(text, edits);
}

function files(target: string): string[] {
  const stat = fs.statSync(target);
  if (stat.isFile()) return /\.(m|c)?tsx?$/.test(target) ? [target] : [];
  return fs
    .readdirSync(target, { withFileTypes: true })
    .filter((e) => e.name !== "node_modules" && !e.name.startsWith("."))
    .flatMap((e) => files(path.join(target, e.name)));
}

const targets = process.argv.slice(2);
if (targets.length === 0) {
  console.error("usage: node scripts/codemods/options-without-parser.ts <file or folder> ...");
  process.exit(2);
}
let changed = 0;
for (const file of targets.flatMap((t) => files(path.resolve(t)))) {
  const before = fs.readFileSync(file, "utf8");
  if (!before.includes(MODULE)) continue;
  let after = before;
  for (let next = rewrite(file, after); next !== after; next = rewrite(file, after)) after = next;
  if (after === before) continue;
  fs.writeFileSync(file, after);
  changed += 1;
  console.log(`changed ${path.relative(process.cwd(), file)}`);
}
console.log(`${String(changed)} files changed. Run your formatter.`);
