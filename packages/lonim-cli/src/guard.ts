// The text guard: the spoken text of each scene file against a Git revision, read from its
// `paragraph` and `say` rows without running it.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { FsCapability, SpawnCapability } from "./capabilities.ts";
import type { Diagnostic } from "./problems.ts";
import { warning, withSource } from "./problems.ts";
import { run } from "./process.ts";
import type { Project, Recipe } from "./recipe.ts";
import { relative, sceneFile } from "./recipe.ts";

// The string literal at the start of `text` (after spaces), unescaped, or null: JS `"…"`, `'…'`
// or `` `…` `` (or a Rust `"…"` of a revision from before the JS scenes).
function literal(text: string): string | null {
  const chars = Array.from(text.trimStart());
  const quote = chars[0];
  if (quote !== '"' && quote !== "'" && quote !== "`") return null;
  let out = "";
  for (let i = 1; i < chars.length; i++) {
    const c = chars[i] ?? "";
    if (c === quote) return out;
    if (c !== "\\") {
      out += c;
      continue;
    }
    i += 1;
    const next = chars[i];
    if (next === undefined) return null;
    if (next === "u") {
      let hex: string;
      if (chars[i + 1] === "{") {
        const close = chars.indexOf("}", i + 2);
        if (close < 0) return null;
        hex = chars.slice(i + 2, close).join("");
        i = close;
      } else {
        hex = chars.slice(i + 1, i + 5).join("");
        i += 4;
      }
      const code = Number.parseInt(hex, 16);
      if (!/^[0-9a-fA-F]+$/.test(hex) || code > 0x10ffff) return null;
      out += String.fromCodePoint(code);
    } else {
      out += next === "n" ? "\n" : next === "t" ? "\t" : next === "r" ? "\r" : next;
    }
  }
  return null;
}

/** Per paragraph: the line of its `s.paragraph(` call and its `s.say(` texts joined with one
 * space. Comment lines are skipped. */
export function spoken(source: string): { line: number; text: string }[] {
  const code = source
    .split("\n")
    .map((l) => (l.trimStart().startsWith("//") ? "" : l))
    .join("\n");
  const out: { line: number; says: string[] }[] = [];
  const pattern = /s\.paragraph\(|s\.say\(/g;
  for (let m = pattern.exec(code); m; m = pattern.exec(code)) {
    if (m[0] === "s.paragraph(") {
      out.push({ line: code.slice(0, m.index).split("\n").length, says: [] });
    } else {
      const text = literal(code.slice(pattern.lastIndex));
      const last = out.at(-1);
      if (text !== null && last) last.says.push(text);
    }
  }
  return out.map(({ line, says }) => ({ line, text: says.join(" ") }));
}

const textAt = (list: readonly { text: string }[], i: number): string | null => list[i]?.text ?? null;

async function git(
  capabilities: Capabilities<SpawnCapability>,
  args: readonly string[],
  cwd: string,
): Promise<string | null> {
  const ran = await run(capabilities, "git", args, { cwd });
  return ran.code === 0 ? ran.stdout : null;
}

/** The scene file of section folder `<slug>/<section>` in the files of a revision: the same
 * path, or one that ends in `<slug>/<section>/scene.{ts,js,rs}` (recipes moved between
 * folders, and scenes were Rust, then JS, then TypeScript). */
function oldScene(files: ReadonlySet<string>, file: string): string | null {
  if (files.has(file)) return file;
  const tail = path.posix.dirname(file).split("/").slice(-2).join("/");
  for (const name of ["scene.ts", "scene.js", "scene.rs"]) {
    const end = `/${tail}/${name}`;
    for (const f of files) if (f.endsWith(end)) return f;
  }
  return null;
}

/** The guard findings of a recipe against the Git revision `reference`
 * (`W-GUARD-TEXT-CHANGED`, each at its paragraph line). */
export async function guardFindings(
  capabilities: Capabilities<FsCapability | SpawnCapability>,
  project: Project,
  recipe: Recipe,
  reference: string,
): Promise<Diagnostic[]> {
  const top = await git(capabilities, ["rev-parse", "--show-toplevel"], recipe.folder);
  if (top === null) throw new Error(`${recipe.folder}: not in a Git checkout`);
  const root = await capabilities.fs.realpath(top.trim());
  const listing = (await git(capabilities, ["ls-tree", "-r", "--name-only", reference], root)) ?? "";
  const files = new Set(listing.split("\n").filter(Boolean));
  const out: Diagnostic[] = [];
  for (const folder of recipe.sections) {
    const file = sceneFile(folder);
    let now: string;
    try {
      now = await capabilities.fs.readFile(file, "utf8");
    } catch (e) {
      throw new Error(`${file}: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
    }
    const before = oldScene(files, path.relative(root, file).split(path.sep).join("/"));
    const old = before === null ? null : await git(capabilities, ["show", `${reference}:${before}`], root);
    if (old === null) continue;
    const was = spoken(old);
    const after = spoken(now);
    let at = -1;
    for (let i = 0; i < Math.max(was.length, after.length); i++) {
      if (textAt(was, i) !== textAt(after, i)) {
        at = i;
        break;
      }
    }
    if (at < 0) continue;
    const line = (after[at] ?? after.at(-1))?.line ?? 1;
    const message = `paragraph ${String(at + 1)} differs from ${reference}: was ${JSON.stringify(textAt(was, at) ?? "(none)")}, now ${JSON.stringify(textAt(after, at) ?? "(none)")}`;
    out.push(
      await withSource(
        capabilities,
        project.root,
        warning("W-GUARD-TEXT-CHANGED", message, {
          location: { file: relative(project, file), line, col: 0 },
          hint: "adding animations must not change the spoken text: restore it, or narrate again if the change is meant",
        }),
      ),
    );
  }
  return out;
}
