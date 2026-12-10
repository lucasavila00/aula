import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

const METHOD = fileURLToPath(new URL("..", import.meta.url));
const AULA = join(METHOD, "../aula");
const ROOT = join(METHOD, "../..");

/** True when `value` looks like the JSON of `npm pack --dry-run --json`. */
function isPackJson(value: unknown): value is { files: { path: string }[] }[] {
  if (!Array.isArray(value)) return false;
  return value.every((entry: unknown) => {
    if (entry === null || typeof entry !== "object" || !("files" in entry)) return false;
    const files = entry.files;
    if (!Array.isArray(files)) return false;
    return files.every(
      (f: unknown) => f !== null && typeof f === "object" && "path" in f && typeof f.path === "string",
    );
  });
}

/** The files that `npm pack` puts in the package of the folder `cwd`. */
function packList(cwd: string): Set<string> {
  // No scripts: prepack replaces package.json, and the files list of the two is the same.
  const out = execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const parsed: unknown = JSON.parse(out);
  if (!isPackJson(parsed) || parsed.length !== 1) throw new Error("npm pack --json: unexpected JSON");
  return new Set(parsed[0]!.files.map((f) => f.path));
}

/** The files of the package that `npm pack` makes from packages/aula, after its build. */
function packedFiles(): Set<string> {
  execFileSync("pnpm", ["--filter", "@beff/aula", "build"], { cwd: ROOT, stdio: "pipe" });
  return packList(AULA);
}

/** Each `node_modules/@beff/aula/<path>` that a Markdown file of aula-method names, with its file. */
function namedPaths(): { file: string; path: string }[] {
  const named: { file: string; path: string }[] = [];
  for (const file of readdirSync(METHOD).filter((f) => f.endsWith(".md") && f !== "CHANGELOG.md")) {
    const text = readFileSync(join(METHOD, file), "utf8");
    for (const match of text.matchAll(/node_modules\/@beff\/aula\/([\w./-]*[\w-])/g)) {
      named.push({ file, path: match[1]! });
    }
  }
  return named;
}

test("each node_modules/@beff/aula path in the method is in the packed @beff/aula", () => {
  const named = namedPaths();
  expect(named.length).toBeGreaterThan(0);
  const files = packedFiles();
  // A path names a file of the package, or a folder that has files of the package.
  const missing = named.filter(({ path }) => {
    const clean = path.replace(/\/$/, "");
    return !files.has(clean) && ![...files].some((f) => f.startsWith(`${clean}/`));
  });
  expect(missing).toEqual([]);
}, 300_000);

test("each skill of the packed method is a folder with SKILL.md, and each local link of its Markdown files names a packed file", () => {
  const files = packList(METHOD);
  const skills = [...files].filter((f) => /^skills\/[^/]+\/SKILL\.md$/.test(f)).toSorted();
  expect(skills).toEqual([
    "skills/aula-video-edit/SKILL.md",
    "skills/aula-video-new/SKILL.md",
    "skills/aula-video-polish/SKILL.md",
    "skills/aula-video-research/SKILL.md",
  ]);
  for (const skill of skills) {
    const name = /^---\nname: (\S+)\n/.exec(readFileSync(join(METHOD, skill), "utf8"))?.[1];
    expect(name).toBe(skill.split("/")[1]);
  }
  const broken: string[] = [];
  for (const file of [...files].filter((f) => f.endsWith(".md") && f !== "CHANGELOG.md")) {
    const text = readFileSync(join(METHOD, file), "utf8");
    for (const match of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      const target = match[1]!.split("#")[0]!;
      if (target === "" || /^[a-z]+:/.test(target)) continue;
      const path = normalize(join(dirname(file), target));
      if (!files.has(path)) broken.push(`${file}: ${match[1]}`);
    }
  }
  expect(broken).toEqual([]);
});
