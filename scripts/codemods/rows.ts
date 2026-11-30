// Codemod for lonim#51: a chapter is a list of rows, and each move is a function.
//
//   node scripts/codemods/rows.ts <file or folder> ...
//
// Run it from a lonim checkout (it uses that checkout's `typescript`) on your chapter modules,
// after you install the new @beff/lonim: it reads the types of your kit to write the hoisted
// declarations. In each .ts file that imports "@beff/lonim", it changes:
//
// - `body: (c) => { … }` of each defineChapter to `rows: () => { …; return [ … ]; }`;
// - the statements before the first row stay before `return [`; a `c.add`, `c.play` or other
//   `c.` call there moves to the start of the first move;
// - `c.paragraph()` to `paragraph()`, `kit.paragraph(c, x)` to `kit.paragraph(x)`, `c.say(x)`
//   to `say(x)`, `c.todo(note)` to `show(note)`;
// - `c.show(note)` and the statements below it to `show(note, (s) => { … })`; with no
//   statements, to the hold `show(note, () => {})`;
// - in a move, `c` to `s`; a declaration in a move that other code uses is hoisted: `let name:
//   Type;` before `return [`, with the type that TypeScript infers, and an assignment in the
//   move;
// - the type `Chapter` to `m.Scene`, and the imports.
//
// It stops with `file:line` for what it cannot convert: code after a say with no show, a row
// inside a loop or a condition, other uses of `c` outside a move, and `c.onEnd`. Run your
// formatter after it.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const MODULE = "@beff/lonim";
const ROWS = new Set(["paragraph", "say", "show", "todo"]);

/** A place that the codemod cannot convert. */
class Stop extends Error {}

interface Edit {
  start: number;
  end: number;
  text: string;
}

function walk(node: ts.Node, f: (n: ts.Node) => void): void {
  f(node);
  node.forEachChild((c) => {
    walk(c, f);
  });
}

/** The compiler options of the tsconfig.json nearest to `file`. */
function options(file: string): ts.CompilerOptions {
  const config = ts.findConfigFile(path.dirname(file), (f) => ts.sys.fileExists(f));
  if (config === undefined) return { strict: true, noEmit: true, allowImportingTsExtensions: true };
  const read = ts.readConfigFile(config, (f) => ts.sys.readFile(f));
  return { ...ts.parseJsonConfigFileContent(read.config, ts.sys, path.dirname(config)).options, noEmit: true };
}

type Kind = "paragraph" | "kitParagraph" | "say" | "show" | "todo";

interface Item {
  kind: Kind;
  statement: ts.ExpressionStatement;
  call: ts.CallExpression;
  /** The statements below a `show`. */
  move: ts.Statement[];
}

/** The text of `file` with each defineChapter body as rows, or the text unchanged. */
function convert(file: string, text: string): string {
  const program = ts.createProgram([file], options(file));
  const sf = program.getSourceFile(file);
  if (sf === undefined) return text;
  const checker = program.getTypeChecker();
  const lineOf = (n: ts.Node): string =>
    `${path.relative(process.cwd(), file)}:${String(sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1)}`;
  const stop = (n: ts.Node, message: string): never => {
    throw new Stop(`${lineOf(n)}: ${message}`);
  };

  // The import of @beff/lonim and its local names.
  const lonim = sf.statements.find(
    (s): s is ts.ImportDeclaration =>
      ts.isImportDeclaration(s) && ts.isStringLiteral(s.moduleSpecifier) && s.moduleSpecifier.text === MODULE,
  );
  const named = lonim?.importClause?.namedBindings;
  if (lonim === undefined || named === undefined || !ts.isNamedImports(named)) return text;
  const imported = new Map(named.elements.map((e) => [(e.propertyName ?? e.name).text, e]));
  const mName = imported.get("m")?.name.text ?? "m";

  // A local `paragraph`, `say` or `show` would hide the row function.
  walk(sf, (n) => {
    const name = (n as { name?: ts.Node }).name;
    const declares =
      ts.isVariableDeclaration(n) ||
      ts.isFunctionDeclaration(n) ||
      ts.isParameter(n) ||
      ts.isBindingElement(n) ||
      ts.isClassDeclaration(n);
    if (declares && name !== undefined && ts.isIdentifier(name) && ["paragraph", "say", "show"].includes(name.text)) {
      stop(name, `rename ${name.text}: the row function ${name.text} needs the name`);
    }
  });

  // Names for types that TypeScript would print as their structure: the exported types of the
  // imported modules (`kit.BalanceSheet`), then the return types of their functions and of this
  // file's top-level functions (`ReturnType<typeof kit.Slot>`).
  const typeNames = new Map<ts.Type, string>();
  const name = (t: ts.Type, text: string): void => {
    if (!typeNames.has(t)) typeNames.set(t, text);
  };
  const returns: [ts.Type, string][] = [];
  const returnOf = (symbol: ts.Symbol, text: string, at: ts.Node): void => {
    for (const sig of checker.getTypeOfSymbolAtLocation(symbol, at).getCallSignatures()) {
      returns.push([checker.getReturnTypeOfSignature(sig), `ReturnType<typeof ${text}>`]);
    }
  };
  for (const s of sf.statements) {
    if (!ts.isImportDeclaration(s)) continue;
    const bindings = s.importClause?.namedBindings;
    const locals =
      bindings === undefined ? [] : ts.isNamespaceImport(bindings) ? [bindings.name] : bindings.elements.map((e) => e.name);
    for (const local of locals) {
      const symbol = checker.getSymbolAtLocation(local);
      if (symbol === undefined || !(symbol.flags & ts.SymbolFlags.Alias)) continue;
      const target = checker.getAliasedSymbol(symbol);
      if (!(target.flags & ts.SymbolFlags.Module)) continue;
      for (const e of checker.getExportsOfModule(target)) {
        const real = e.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(e) : e;
        if (real.flags & (ts.SymbolFlags.TypeAlias | ts.SymbolFlags.Interface | ts.SymbolFlags.Class)) {
          name(checker.getDeclaredTypeOfSymbol(real), `${local.text}.${e.name}`);
        }
        if (real.flags & ts.SymbolFlags.Function) returnOf(real, `${local.text}.${e.name}`, sf);
      }
    }
  }
  const topLevel = (stmts: readonly ts.Statement[]): void => {
    for (const s of stmts) {
      if (ts.isFunctionDeclaration(s) && s.name !== undefined) {
        const symbol = checker.getSymbolAtLocation(s.name);
        if (symbol !== undefined) returnOf(symbol, s.name.text, s);
      }
      if (ts.isVariableStatement(s)) {
        for (const d of s.declarationList.declarations) {
          const symbol = ts.isIdentifier(d.name) ? checker.getSymbolAtLocation(d.name) : undefined;
          if (symbol !== undefined && ts.isIdentifier(d.name)) returnOf(symbol, d.name.text, d);
        }
      }
    }
  };
  topLevel(sf.statements);
  const typeText = (t: ts.Type, at: ts.Node): string => {
    const plain = checker.typeToString(
      t,
      at,
      ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope,
    );
    if (!plain.includes("{")) return plain;
    const named = (u: ts.Type): string | undefined => typeNames.get(u) ?? returns.find(([r]) => r === u)?.[1];
    const direct = named(t);
    if (direct !== undefined) return direct;
    if (checker.isArrayType(t)) {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- isArrayType says it is a reference
      const [element] = checker.getTypeArguments(t as ts.TypeReference);
      const inner = element === undefined ? undefined : named(element);
      if (inner !== undefined) return inner.includes("<") ? `Array<${inner}>` : `${inner}[]`;
    }
    return plain;
  };

  const edits: Edit[] = [];
  const used = new Set<string>();
  let usesM = false;

  // The type `Chapter` of a helper parameter: `m.Scene`.
  const chapterType = imported.get("Chapter");
  if (chapterType !== undefined) {
    walk(sf, (n) => {
      if (ts.isTypeReferenceNode(n) && ts.isIdentifier(n.typeName) && n.typeName.text === chapterType.name.text) {
        edits.push({ start: n.getStart(sf), end: n.getEnd(), text: `${mName}.Scene` });
        usesM = true;
      }
    });
  }

  walk(sf, (n) => {
    if (!ts.isCallExpression(n) || !ts.isIdentifier(n.expression) || n.expression.text !== "defineChapter") return;
    const fields = n.arguments[0];
    if (fields === undefined || !ts.isObjectLiteralExpression(fields)) return;
    const body = fields.properties.find(
      (p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && p.name.getText(sf) === "body",
    );
    if (body === undefined) return;
    const fn = body.initializer;
    if (!(ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) || !ts.isBlock(fn.body)) {
      stop(body, "body is not a function with a block");
      return;
    }
    const param = fn.parameters[0];
    if (param === undefined || !ts.isIdentifier(param.name)) {
      stop(fn, "body has no chapter parameter");
      return;
    }
    const cSymbol = checker.getSymbolAtLocation(param.name);
    const isC = (e: ts.Node): boolean => ts.isIdentifier(e) && checker.getSymbolAtLocation(e) === cSymbol;
    const block = fn.body;

    /** The row kind of a call, if it is one. */
    const rowKind = (call: ts.CallExpression): Kind | undefined => {
      const callee = call.expression;
      if (!ts.isPropertyAccessExpression(callee)) return undefined;
      const name = callee.name.text;
      if (isC(callee.expression) && ROWS.has(name)) return name as Kind;
      const first = call.arguments[0];
      if (name === "paragraph" && first !== undefined && isC(first)) return "kitParagraph";
      return undefined;
    };
    const rowOf = (s: ts.Statement): { call: ts.CallExpression; kind: Kind } | undefined => {
      if (!ts.isExpressionStatement(s) || !ts.isCallExpression(s.expression)) return undefined;
      const kind = rowKind(s.expression);
      return kind === undefined ? undefined : { call: s.expression, kind };
    };

    // Split the body: the prelude, the `c.` calls of the prelude, and the rows.
    const prelude: ts.Statement[] = [];
    const deferred: ts.Statement[] = [];
    const items: Item[] = [];
    for (const s of block.statements) {
      const r = rowOf(s);
      if (r !== undefined && ts.isExpressionStatement(s)) {
        items.push({ kind: r.kind, statement: s, call: r.call, move: [] });
        continue;
      }
      walk(s, (x) => {
        if (ts.isCallExpression(x) && rowKind(x) !== undefined) stop(x, "a row inside a loop, a condition or a function");
        if (ts.isPropertyAccessExpression(x) && isC(x.expression) && x.name.text === "onEnd") {
          stop(x, "c.onEnd: return the findings from a paragraph check instead");
        }
      });
      const last = items.at(-1);
      if (last === undefined) {
        const top =
          ts.isExpressionStatement(s) &&
          ts.isCallExpression(s.expression) &&
          ts.isPropertyAccessExpression(s.expression.expression) &&
          isC(s.expression.expression.expression);
        if (top) {
          deferred.push(s);
          continue;
        }
        walk(s, (x) => {
          if (isC(x)) stop(x, "the chapter is used in code before the rows; only a move can use it");
        });
        prelude.push(s);
      } else if (last.kind === "show") {
        last.move.push(s);
      } else {
        stop(s, `code after a ${last.kind === "kitParagraph" ? "paragraph" : last.kind} with no show above it`);
      }
    }
    if (deferred.length) {
      const first = items.find((i) => i.kind === "show");
      if (first === undefined) {
        const d = deferred[0];
        if (d !== undefined) stop(d, "a call before the rows, and no show to move it to");
      } else {
        first.move.unshift(...deferred);
      }
    }
    // A row's arguments use no chapter and no object of a move.
    for (const item of items) {
      const args = item.kind === "kitParagraph" ? item.call.arguments.slice(1) : item.call.arguments;
      for (const a of args) {
        walk(a, (x) => {
          if (isC(x)) stop(x, "a row argument uses the chapter");
        });
      }
    }

    topLevel(prelude);

    // Hoisting: declarations in a move that code outside the move uses.
    const hoisted = new Map<string, string>();
    const hoist = new Set<ts.VariableStatement>();
    const moves = items.filter((i) => i.kind === "show" && i.move.length);
    for (const item of moves) {
      const first = item.move[0];
      const last = item.move.at(-1);
      if (first === undefined || last === undefined) continue;
      const inside = (x: ts.Node): boolean =>
        item.move.some((s) => x.getStart(sf) >= s.getStart(sf) && x.getEnd() <= s.getEnd());
      for (const s of item.move) {
        if (ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s)) {
          stop(s, "a function or class declaration in a move: declare it before the rows");
        }
        if (!ts.isVariableStatement(s)) continue;
        const names: ts.Identifier[] = [];
        const collect = (b: ts.BindingName): void => {
          if (ts.isIdentifier(b)) names.push(b);
          else for (const e of b.elements) if (!ts.isOmittedExpression(e)) collect(e.name);
        };
        for (const d of s.declarationList.declarations) collect(d.name);
        const symbols = new Set(names.map((id) => checker.getSymbolAtLocation(id)));
        let outside = false;
        walk(block, (x) => {
          if (ts.isIdentifier(x) && !inside(x) && symbols.has(checker.getSymbolAtLocation(x))) outside = true;
        });
        if (!outside) continue;
        hoist.add(s);
        for (const d of s.declarationList.declarations) {
          const ids: ts.Identifier[] = [];
          const each = (b: ts.BindingName): void => {
            if (ts.isIdentifier(b)) ids.push(b);
            else for (const e of b.elements) if (!ts.isOmittedExpression(e)) each(e.name);
          };
          each(d.name);
          for (const id of ids) {
            const type =
              ts.isIdentifier(d.name) && d.type !== undefined
                ? d.type.getText(sf)
                : typeText(checker.getWidenedType(checker.getTypeAtLocation(id)), block);
            if (type === "any") console.warn(`${lineOf(id)}: ${id.text} has the type any`);
            if (type.includes("{")) stop(id, `write the type of ${id.text} by hand: ${type}`);
            const before = hoisted.get(id.text);
            if (before !== undefined && before !== type) {
              stop(id, `${id.text} is declared in two moves with two types (${before}, ${type})`);
            }
            hoisted.set(id.text, type);
          }
        }
      }
    }

    // The text of a range with the chapter parameter renamed to `scene`.
    const renames = (stmts: readonly ts.Statement[], scene: string): Edit[] => {
      const out: Edit[] = [];
      for (const s of stmts) {
        walk(s, (x) => {
          if (isC(x)) out.push({ start: x.getStart(sf), end: x.getEnd(), text: scene });
        });
      }
      return out;
    };
    const slice = (start: number, end: number, all: readonly Edit[]): string => {
      let out = "";
      let at = start;
      for (const e of all.filter((e) => e.start >= start && e.end <= end).toSorted((a, b) => a.start - b.start)) {
        out += text.slice(at, e.start) + e.text;
        at = e.end;
      }
      return out + text.slice(at, end);
    };
    const statementText = (s: ts.Statement, all: readonly Edit[]): string => {
      const lead = text.slice(s.getFullStart(), s.getStart(sf));
      if (!ts.isVariableStatement(s) || !hoist.has(s)) return lead + slice(s.getStart(sf), s.getEnd(), all);
      const parts = s.declarationList.declarations.flatMap((d) => {
        if (d.initializer === undefined) return [];
        const target = slice(d.name.getStart(sf), d.name.getEnd(), all);
        const value = slice(d.initializer.getStart(sf), d.initializer.getEnd(), all);
        return [ts.isObjectBindingPattern(d.name) ? `(${target} = ${value});` : `${target} = ${value};`];
      });
      return lead + parts.join("\n");
    };
    const args = (call: ts.CallExpression, from = 0): string => {
      const list = call.arguments.slice(from);
      const first = list[0];
      const last = list.at(-1);
      if (first === undefined || last === undefined) return "";
      return text.slice(first.getStart(sf), last.getEnd());
    };

    const rows: string[] = [];
    for (const item of items) {
      const lead = text.slice(item.statement.getFullStart(), item.statement.getStart(sf));
      let row: string;
      if (item.kind === "paragraph") {
        used.add("paragraph");
        row = `paragraph(${args(item.call)})`;
      } else if (item.kind === "kitParagraph") {
        row = `${item.call.expression.getText(sf)}(${args(item.call, 1)})`;
      } else if (item.kind === "say") {
        used.add("say");
        row = `say(${args(item.call)})`;
      } else if (item.kind === "todo") {
        used.add("show");
        row = `show(${args(item.call)})`;
      } else if (item.move.length === 0) {
        used.add("show");
        row = `show(${args(item.call)}, () => {})`;
      } else {
        used.add("show");
        let scene = "s";
        for (const s of item.move) {
          walk(s, (x) => {
            if (ts.isIdentifier(x) && x.text === "s") scene = "scene";
          });
        }
        const all = renames(item.move, scene);
        const code = item.move.map((s) => statementText(s, all)).join("");
        row = `show(${args(item.call)}, (${all.length ? scene : ""}) => {${code}\n})`;
      }
      rows.push(`${lead}${row},`);
    }
    const tail = text.slice(block.statements.at(-1)?.getEnd() ?? block.getStart(sf) + 1, block.getEnd() - 1);
    const list = `[${rows.join("")}${tail}]`;
    const before = prelude.map((s) => statementText(s, [])).join("");
    const lets = [...hoisted].map(([name, type]) => `\nlet ${name}: ${type};`).join("");
    const rowsFn = before === "" && lets === "" ? `() => ${list}` : `() => {${before}${lets}\n\nreturn ${list};\n}`;
    edits.push({ start: body.getStart(sf), end: body.getEnd(), text: `rows: ${rowsFn}` });
  });
  if (edits.length === 0) return text;

  // The imports: the row functions, `m` for `m.Scene`, and no `Chapter`.
  const keep = named.elements.filter((e) => (e.propertyName ?? e.name).text !== "Chapter").map((e) => e.getText(sf));
  const names = new Set(named.elements.map((e) => (e.propertyName ?? e.name).text));
  if (usesM && !names.has("m")) keep.unshift("m");
  for (const name of ["paragraph", "say", "show"]) if (used.has(name) && !names.has(name)) keep.push(name);
  edits.push({ start: named.getStart(sf), end: named.getEnd(), text: `{ ${keep.join(", ")} }` });

  let out = text;
  for (const e of edits.toSorted((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
}

function files(target: string): string[] {
  const stat = fs.statSync(target);
  if (stat.isFile()) return /\.(m|c)?ts$/.test(target) ? [target] : [];
  return fs
    .readdirSync(target, { withFileTypes: true })
    .filter((e) => e.name !== "node_modules" && !e.name.startsWith("."))
    .flatMap((e) => files(path.join(target, e.name)));
}

const targets = process.argv.slice(2);
if (targets.length === 0) {
  console.error("usage: node scripts/codemods/rows.ts <file or folder> ...");
  process.exit(2);
}
let changed = 0;
let stopped = 0;
for (const file of targets.flatMap((t) => files(path.resolve(t)))) {
  const before = fs.readFileSync(file, "utf8");
  if (!before.includes(MODULE) || !before.includes("defineChapter")) continue;
  let after: string;
  try {
    after = convert(file, before);
  } catch (e) {
    if (!(e instanceof Stop)) throw e;
    console.error(e.message);
    stopped += 1;
    continue;
  }
  if (after === before) continue;
  fs.writeFileSync(file, after);
  changed += 1;
  console.log(`changed ${path.relative(process.cwd(), file)}`);
}
console.log(`${String(changed)} files changed, ${String(stopped)} stopped. Run your formatter.`);
if (stopped) process.exitCode = 1;
