// Codemod for lonim#27: a chapter is `defineChapter`, not `defineScene`.
//
//   node scripts/codemods/define-chapter.ts <file or folder> ...
//
// Run it from a lonim checkout (it uses that checkout's `typescript`) on your chapter modules,
// kits and tests. It changes, in each .ts file that imports "@beff/lonim":
//
// - the imported names: defineScene → defineChapter, isSceneDefinition → isChapterDefinition,
//   runScene → runChapter, SceneDefinition → ChapterDefinition, SceneRun → ChapterRun,
//   Scene → Chapter, Chapter → ChapterFields; `m.Scene` → `Chapter`, with `type Chapter` added
//   to the import of `m` (the chapter type is not on `m`);
// - each `defineChapter({ heading, metaphor }, (s) => { … })` to one object,
//   `defineChapter({ heading, metaphor, body: (c) => { … } })`;
// - the chapter parameter `s` of a body, or of a function that takes `m.Scene`, to `c`, and
//   its `.chapter` to `.position`;
// - the codes "E-SCENE-…" in strings to "E-CHAPTER-…".
//
// Run your formatter after it: the moved bodies keep their old indentation.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const MODULE = "@beff/lonim";
const NAMES: Record<string, string> = {
  defineScene: "defineChapter",
  isSceneDefinition: "isChapterDefinition",
  runScene: "runChapter",
  SceneDefinition: "ChapterDefinition",
  SceneRun: "ChapterRun",
  Scene: "Chapter",
  Chapter: "ChapterFields",
};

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
    if (e.end > last) continue; // an overlapping edit: the first one wins
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
    last = e.start;
  }
  return out;
}

/** A language service over one file: references and renames inside it. */
function service(file: string, text: string): ts.LanguageService {
  const host: ts.LanguageServiceHost = {
    getScriptFileNames: () => [file],
    getScriptVersion: () => "1",
    getScriptSnapshot: (f) => (f === file ? ts.ScriptSnapshot.fromString(text) : undefined),
    getCurrentDirectory: () => path.dirname(file),
    getCompilationSettings: () => ({ noLib: true, noResolve: true, allowJs: true }),
    getDefaultLibFileName: () => "lib.d.ts",
    fileExists: (f) => f === file,
    readFile: (f) => (f === file ? text : undefined),
  };
  return ts.createLanguageService(host);
}

function isLonim(spec: ts.Expression): boolean {
  return ts.isStringLiteral(spec) && (spec.text === MODULE || spec.text.startsWith(`${MODULE}/`));
}

function walk(node: ts.Node, f: (n: ts.Node) => void): void {
  f(node);
  node.forEachChild((c) => {
    walk(c, f);
  });
}

/** Step 1: the imported names, `m.Scene`, namespace members and the error codes. */
function renameNames(file: string, text: string): string {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const ls = service(file, text);
  const edits: Edit[] = [];
  const namespaces = new Set<string>(); // `import * as X from "@beff/lonim"`
  let m: string | undefined; // the local name of `m`
  let mImport: ts.NamedImports | undefined;
  let hasChapter = false;
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !isLonim(st.moduleSpecifier)) continue;
    const bindings = st.importClause?.namedBindings;
    if (bindings === undefined) continue;
    if (ts.isNamespaceImport(bindings)) {
      namespaces.add(bindings.name.text);
      continue;
    }
    for (const el of bindings.elements) {
      const imported = (el.propertyName ?? el.name).text;
      if (imported === "m") [m, mImport] = [el.name.text, bindings];
      if (imported === "Scene" && el.propertyName === undefined) hasChapter = true;
      const to = NAMES[imported];
      if (to === undefined) continue;
      if (el.propertyName !== undefined) {
        // `defineScene as d`: only the imported name changes.
        edits.push({ start: el.propertyName.getStart(sf), end: el.propertyName.end, text: to });
        continue;
      }
      for (const loc of ls.findRenameLocations(file, el.name.getStart(sf), false, false, {}) ?? []) {
        edits.push({ start: loc.textSpan.start, end: loc.textSpan.start + loc.textSpan.length, text: to });
      }
    }
  }
  let mScene = false;
  walk(sf, (n) => {
    let left: ts.Node | undefined;
    let name: ts.Identifier | ts.PrivateIdentifier | undefined;
    if (ts.isPropertyAccessExpression(n)) [left, name] = [n.expression, n.name];
    else if (ts.isQualifiedName(n)) [left, name] = [n.left, n.right];
    if (left !== undefined && name !== undefined && ts.isIdentifier(left) && ts.isIdentifier(name)) {
      if (left.text === m && name.text === "Scene") {
        edits.push({ start: n.getStart(sf), end: n.end, text: "Chapter" });
        mScene = true;
      }
      const to = namespaces.has(left.text) ? NAMES[name.text] : undefined;
      if (to !== undefined) edits.push({ start: name.getStart(sf), end: name.end, text: to });
    }
    if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && n.text.includes("E-SCENE-")) {
      const raw = n.getText(sf);
      edits.push({ start: n.getStart(sf), end: n.end, text: raw.replaceAll("E-SCENE-", "E-CHAPTER-") });
    }
  });
  const last = mImport?.elements.at(-1);
  if (mScene && !hasChapter && last !== undefined) {
    const typeOnly = mImport?.parent.isTypeOnly === true;
    edits.push({ start: last.end, end: last.end, text: typeOnly ? ", Chapter" : ", type Chapter" });
  }
  return apply(text, edits);
}

/** True for a type annotation that names the chapter object (after step 1). */
function isChapterType(t: ts.TypeNode | undefined, chapter: Set<string>): boolean {
  if (t === undefined || !ts.isTypeReferenceNode(t)) return false;
  const n = t.typeName;
  return ts.isIdentifier(n) && chapter.has(n.text);
}

/** The local names that the "@beff/lonim" imports give to `imported`. */
function localNames(sf: ts.SourceFile, imported: string): Set<string> {
  const names = new Set<string>();
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !isLonim(st.moduleSpecifier)) continue;
    const bindings = st.importClause?.namedBindings;
    if (bindings === undefined || !ts.isNamedImports(bindings)) continue;
    for (const el of bindings.elements) {
      if ((el.propertyName ?? el.name).text === imported) names.add(el.name.text);
    }
  }
  return names;
}

/** The `defineChapter(fields, body)` calls of the old form. */
function oldCalls(sf: ts.SourceFile): { fields: ts.ObjectLiteralExpression; body: ts.Expression }[] {
  const define = localNames(sf, "defineChapter");
  const calls: { fields: ts.ObjectLiteralExpression; body: ts.Expression }[] = [];
  walk(sf, (n) => {
    if (!ts.isCallExpression(n) || !ts.isIdentifier(n.expression) || !define.has(n.expression.text)) return;
    const [fields, body] = n.arguments;
    if (n.arguments.length === 2 && fields !== undefined && body !== undefined && ts.isObjectLiteralExpression(fields)) {
      calls.push({ fields, body });
    }
  });
  return calls;
}

/** Step 2: the chapter parameter `s` of a body, or of a function that takes `Chapter`, to `c`,
 * and its `.chapter` to `.position`. */
function renameParameters(file: string, text: string): string {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const ls = service(file, text);
  const chapter = localNames(sf, "Chapter");
  const params: ts.ParameterDeclaration[] = [];
  for (const { body } of oldCalls(sf)) {
    if ((ts.isArrowFunction(body) || ts.isFunctionExpression(body)) && body.parameters[0] !== undefined) {
      params.push(body.parameters[0]);
    }
  }
  walk(sf, (n) => {
    if (ts.isParameter(n) && isChapterType(n.type, chapter)) params.push(n);
  });
  const edits: Edit[] = [];
  for (const p of params) {
    if (!ts.isIdentifier(p.name)) continue;
    let usesC = false;
    walk(p.parent, (n) => {
      if (ts.isIdentifier(n) && n.text === "c") usesC = true;
    });
    const rename = p.name.text === "s" && !usesC;
    for (const loc of ls.findRenameLocations(file, p.name.getStart(sf), false, false, {}) ?? []) {
      const end = loc.textSpan.start + loc.textSpan.length;
      if (rename) edits.push({ start: loc.textSpan.start, end, text: "c" });
      // `s.chapter` (the chapter number and count) is `c.position`.
      const m = /^(\s*\??\.\s*)chapter\b/.exec(text.slice(end));
      if (m?.[1] !== undefined) {
        const at = end + m[1].length;
        edits.push({ start: at, end: at + "chapter".length, text: "position" });
      }
    }
  }
  return apply(text, edits);
}

/** Step 3: `defineChapter(fields, body)` to one object, `defineChapter({ ...fields, body })`. */
function reshape(file: string, text: string): string {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const edits: Edit[] = [];
  for (const { fields, body } of oldCalls(sf)) {
    const last = fields.properties.at(-1);
    const bodyText = body.getText(sf);
    if (last === undefined) {
      edits.push({ start: fields.getStart(sf), end: fields.end, text: `{ body: ${bodyText} }` });
    } else {
      edits.push({ start: last.end, end: last.end, text: `,\n    body: ${bodyText}` });
    }
    edits.push({ start: fields.end, end: body.end, text: "" });
  }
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
  console.error("usage: node scripts/codemods/define-chapter.ts <file or folder> ...");
  process.exit(2);
}
let changed = 0;
for (const file of targets.flatMap((t) => files(path.resolve(t)))) {
  const before = fs.readFileSync(file, "utf8");
  if (!before.includes(MODULE) && !before.includes("E-SCENE-")) continue;
  const after = reshape(file, renameParameters(file, renameNames(file, before)));
  if (after === before) continue;
  fs.writeFileSync(file, after);
  changed += 1;
  console.log(`changed ${path.relative(process.cwd(), file)}`);
}
console.log(`${String(changed)} files changed. Run your formatter.`);
