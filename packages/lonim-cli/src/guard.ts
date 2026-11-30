// The text guard: the spoken text of each scene file against a Git revision, read from its
// `paragraph` and `say` rows without running it.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { FsCapability, SpawnCapability } from "./capabilities.ts";
import type { Location } from "@beff/lonim/text";

import type { Diagnostic } from "./problems.ts";
import { warning, withSource } from "./problems.ts";
import { run } from "./process.ts";
import type { Workspace, Project } from "./project.ts";
import { relative } from "./project.ts";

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

/** Per paragraph: the line of its `paragraph(` call (`s.paragraph(`, or a kit's wrapper such
 * as `kit.paragraph(s, …)`) and its `s.say(` texts joined with one space. Comment lines are
 * skipped. */
export function spoken(source: string): { line: number; text: string }[] {
  const code = source
    .split("\n")
    .map((l) => (l.trimStart().startsWith("//") ? "" : l))
    .join("\n");
  const out: { line: number; says: string[] }[] = [];
  const pattern = /\bparagraph\(|\bs\.say\(/g;
  for (let m = pattern.exec(code); m; m = pattern.exec(code)) {
    if (m[0] === "paragraph(") {
      out.push({ line: code.slice(0, m.index).split("\n").length, says: [] });
    } else {
      const text = literal(code.slice(pattern.lastIndex));
      const last = out.at(-1);
      if (text !== null && last) last.says.push(text);
    }
  }
  return out.map(({ line, says }) => ({ line, text: says.join(" ") }));
}

/** The heading of a scene file: the string literal after its first `heading:`, or null. */
export function headingOf(source: string): string | null {
  const at = /\bheading\s*:/.exec(source);
  return at ? literal(source.slice(at.index + at[0].length)) : null;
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

/** The source of the scene file with heading `heading` on revision `reference`: the file at
 * `same` when its heading is the same, else the first other file with that heading. Null when
 * no file of the revision has it. Chapters match by heading, so a moved file still compares. */
async function counterpart(
  capabilities: Capabilities<SpawnCapability>,
  root: string,
  reference: string,
  heading: string,
  same: string,
): Promise<string | null> {
  const found = await git(capabilities, ["grep", "-l", "-F", "-e", heading, reference, "--", "*.ts", "*.js"], root);
  const files = (found ?? "")
    .split("\n")
    .filter(Boolean)
    .map((line) => line.slice(reference.length + 1));
  for (const file of [same, ...files.filter((f) => f !== same)]) {
    const source = await git(capabilities, ["show", `${reference}:${file}`], root);
    if (source !== null && headingOf(source) === heading) return source;
  }
  return null;
}

/** The guard findings of a project against the Git revision `reference`
 * (`W-GUARD-TEXT-CHANGED`, each at its paragraph line). Each chapter compares with the scene
 * file of the revision that has the same heading; a chapter with none is a finding too. */
export async function guardFindings(
  capabilities: Capabilities<FsCapability | SpawnCapability>,
  workspace: Workspace,
  project: Project,
  reference: string,
): Promise<Diagnostic[]> {
  const top = await git(capabilities, ["rev-parse", "--show-toplevel"], project.folder);
  if (top === null) throw new Error(`${project.folder}: not in a Git checkout`);
  const root = await capabilities.fs.realpath(top.trim());
  if ((await git(capabilities, ["rev-parse", "--verify", "--quiet", `${reference}^{commit}`], root)) === null)
    throw new Error(`${reference}: not a Git revision`);
  const out: Diagnostic[] = [];
  for (const scene of project.chapters) {
    const file = scene.place.file;
    let now: string;
    try {
      now = await capabilities.fs.readFile(file, "utf8");
    } catch (e) {
      throw new Error(`${file}: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
    }
    const location = (line: number): Location => ({ file: relative(workspace, file), line, col: 0 });
    const hint =
      "adding animations must not change the spoken text: restore it, or narrate again if the change is meant";
    const heading = scene.chapter.heading;
    const same = path.relative(root, file).split(path.sep).join("/");
    const old = await counterpart(capabilities, root, reference, heading, same);
    if (old === null) {
      const message = `no chapter of ${reference} has the heading ${JSON.stringify(heading)}`;
      out.push(
        await withSource(
          capabilities,
          workspace.root,
          warning("W-GUARD-TEXT-CHANGED", message, { location: location(scene.place.line), hint }),
        ),
      );
      continue;
    }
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
        workspace.root,
        warning("W-GUARD-TEXT-CHANGED", message, { location: location(line), hint }),
      ),
    );
  }
  return out;
}
