// The code blocks of the documentation: each one, except `bash` blocks, has a marker line
// before it, `<!-- snippet: <path>[#<fragment>] -->`, and is a copy of that part of a checked
// file (typechecked, linted or run in a test). Without a fragment, the block is the whole file.
// A fragment is a `// #region <name>` of the file, a top-level key of a JSON file, or
// top-level TypeScript declarations by name (`#FigureOptions,figure`), each with its doc
// comment. docs.test.ts checks the copies; fill.ts writes them.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";

export const ROOT = fileURLToPath(new URL("../..", import.meta.url));
export const PAGES = [
  "README.md",
  "packages/aula/GUIDE.md",
  "packages/aula-method/README.md",
  "packages/aula-method/SKILL.md",
  "packages/aula-method/RULES.md",
  "packages/aula-method/REVIEW.md",
  ...["humans", "agents"].flatMap((reader) =>
    readdirSync(path.join(ROOT, "docs", reader))
      .filter((f) => f.endsWith(".md"))
      .map((f) => `docs/${reader}/${f}`),
  ),
];

export interface Block {
  page: string;
  /** The 1-based line of the opening fence. */
  line: number;
  /** The 0-based index of the closing fence. */
  end: number;
  language: string;
  marker: string | null;
  text: string;
}

export function blocks(page: string): Block[] {
  const lines = readFileSync(path.join(ROOT, page), "utf8").split("\n");
  const out: Block[] = [];
  for (let i = 0; i < lines.length; i++) {
    const open = /^```(\S*)$/.exec(lines[i] ?? "");
    if (open === null) continue;
    const end = lines.findIndex((l, k) => k > i && l === "```");
    if (end < 0) throw new Error(`${page}:${String(i + 1)}: the code block has no end`);
    const marker = /^<!-- snippet: (\S+) -->$/.exec(lines[i - 1] ?? "");
    out.push({
      page,
      line: i + 1,
      end,
      language: open[1] ?? "",
      marker: marker?.[1] ?? null,
      text: lines.slice(i + 1, end).join("\n"),
    });
    i = end;
  }
  return out;
}

function dedent(text: string): string {
  const lines = text.split("\n");
  const indents = lines.filter((l) => l.trim() !== "").map((l) => /^ */.exec(l)?.[0].length ?? 0);
  const cut = Math.min(...indents);
  return lines.map((l) => l.slice(cut)).join("\n");
}

function region(source: string, name: string): string | null {
  const lines = source.split("\n");
  const start = lines.findIndex((l) => l.trim() === `// #region ${name}`);
  if (start < 0) return null;
  const end = lines.findIndex((l, k) => k > start && l.trim() === `// #endregion ${name}`);
  if (end < 0) throw new Error(`#region ${name} has no #endregion ${name}`);
  return dedent(lines.slice(start + 1, end).join("\n"));
}

function jsonKey(file: string, source: string, key: string): string {
  const json = ts.parseJsonText(file, source);
  const root = json.statements[0]?.expression;
  if (root === undefined || !ts.isObjectLiteralExpression(root)) throw new Error(`${file} is not a JSON object`);
  const property = root.properties.find(
    (p) => p.name !== undefined && ts.isStringLiteral(p.name) && p.name.text === key,
  );
  if (property === undefined) throw new Error(`${file} has no key "${key}"`);
  const start = property.getStart(json);
  const column = start - source.lastIndexOf("\n", start) - 1;
  return dedent(" ".repeat(column) + source.slice(start, property.end));
}

function declaredNames(statement: ts.Statement): string[] {
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.flatMap((d) => (ts.isIdentifier(d.name) ? [d.name.text] : []));
  }
  if (
    ts.isFunctionDeclaration(statement) ||
    ts.isInterfaceDeclaration(statement) ||
    ts.isTypeAliasDeclaration(statement) ||
    ts.isClassDeclaration(statement)
  ) {
    return statement.name === undefined ? [] : [statement.name.text];
  }
  return [];
}

function declarations(file: string, source: string, names: string[]): string {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  return names
    .map((name) => {
      const statement = sf.statements.find((s) => declaredNames(s).includes(name));
      if (statement === undefined) throw new Error(`${file} has no top-level declaration "${name}"`);
      // The doc comment only: a comment that a blank line separates (a file header) stays out.
      const leading = source.slice(statement.getFullStart(), statement.getStart(sf));
      const doc = leading.slice(leading.lastIndexOf("\n\n") + 1).replace(/^\s*\n/, "");
      return (doc + source.slice(statement.getStart(sf), statement.end)).trimEnd();
    })
    .join("\n\n");
}

/** The text that a marker names. */
export function snippet(marker: string): string {
  const [file = "", fragment] = marker.split("#");
  const source = readFileSync(path.join(ROOT, file), "utf8");
  if (fragment === undefined) return source.trimEnd();
  const r = region(source, fragment);
  if (r !== null) return r.trimEnd();
  if (file.endsWith(".json")) return jsonKey(file, source, fragment);
  return declarations(file, source, fragment.split(","));
}
