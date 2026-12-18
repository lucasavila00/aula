// The graph of the workspace packages: which package uses which, from the workspace dependencies
// of each package.json and the import lines of the sources. The boundary test checks the imports
// with it, and the job `changes` of CI (ci-jobs.ts) finds the packages that a change can affect.
// It uses only `node:` modules and `git ls-files`: CI runs it with no `pnpm install`.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

/** The files in Git under `folder` (`""` for the root) that match `patterns`, from `folder`. */
function gitFiles(patterns: readonly string[], folder: string): string[] {
  return execFileSync("git", ["ls-files", "-z", "--", ...patterns], { cwd: path.join(ROOT, folder), encoding: "utf8" })
    .split("\0")
    .filter((f) => f !== "");
}

/** The workspace package folders (pnpm-workspace.yaml: packages/*, examples/*, projects/*, fixtures).
 * `:(glob)`: a `*` stays in one folder, as in pnpm, so the npm packages of the hosted files
 * (packages/assets/<name>/) are not workspace packages. */
function workspaceFolders(): string[] {
  return gitFiles(
    ["packages/*/package.json", "examples/*/package.json", "projects/*/package.json", "fixtures/package.json"].map(
      (pattern) => `:(glob)${pattern}`,
    ),
    "",
  ).map((f) => path.dirname(f));
}

export const FOLDERS = workspaceFolders();

/** The folder of each workspace package, by its name in package.json. */
export const BY_NAME = new Map<string, string>(
  FOLDERS.map((folder) => {
    const manifest: unknown = JSON.parse(readFileSync(path.join(ROOT, folder, "package.json"), "utf8"));
    const name: unknown = typeof manifest === "object" && manifest != null ? Reflect.get(manifest, "name") : undefined;
    return [String(name), folder];
  }),
);

/** The workspace package folder that holds `file` (a path from the root), or undefined. */
export function folderOf(file: string, folders: readonly string[]): string | null | undefined {
  return folders.filter((f) => file === f || file.startsWith(`${f}/`)).toSorted((a, b) => b.length - a.length)[0];
}

/** The workspace folders that have a Vitest file (`*.test.ts`). */
export function testFolders(): string[] {
  return [...new Set(gitFiles(["*.test.ts"], "").flatMap((file) => folderOf(file, FOLDERS) ?? []))];
}

/** The workspace dependencies of a package's package.json, as folders. */
function manifestDependencies(folder: string): string[] {
  const manifest: unknown = JSON.parse(readFileSync(path.join(ROOT, folder, "package.json"), "utf8"));
  const names = ["dependencies", "devDependencies", "peerDependencies"].flatMap((key) => {
    const table: unknown = typeof manifest === "object" && manifest != null ? Reflect.get(manifest, key) : undefined;
    return typeof table === "object" && table != null ? Object.keys(table) : [];
  });
  return names.flatMap((name) => BY_NAME.get(name) ?? []);
}

/** Only the source files in Git: no node_modules, build output or Python environments. */
export function sources(folder: string): string[] {
  return gitFiles(["*.ts", "*.tsx", "*.mts", "*.js", "*.mjs"], folder)
    .map((f) => path.join(folder, f))
    .filter((f) => !["generated", "dist"].some((skip) => f.includes(`${path.sep}${skip}${path.sep}`)));
}

/** The module specifiers of the import lines of a source: static imports and re-exports at the
 * start of a line, and dynamic imports. Import lines in template strings (fixtures) start with
 * a backtick or a quote, so they do not count. */
function specifiers(text: string): string[] {
  const statics = text.matchAll(/^\s*(?:import|export)\b[^;"'`]*?\bfrom\s*["']([^"']+)["']/gm);
  const bare = text.matchAll(/^\s*import\s*["']([^"']+)["']/gm);
  const dynamic = text.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g);
  return [...statics, ...bare, ...dynamic].map((m) => m[1] ?? "");
}

/** The target of a relative import that leaves every workspace package. */
export const OUTSIDE = "(no package)";

/** The workspace package folder that a specifier of `file` names, or null for an npm package,
 * a Node module or a file of the same package. */
function target(file: string, spec: string, own: string): string | null | undefined {
  if (spec.startsWith(".")) {
    const resolved = path.relative(ROOT, path.resolve(ROOT, path.dirname(file), spec));
    // The vitest.config.ts of a package folder takes the root's Vitest config (`testsIn`): tool
    // config, not code of the package.
    if (resolved === "vitest.config.ts") return null;
    const found = folderOf(resolved, FOLDERS);
    if (found == null) return OUTSIDE;
    return found === own ? null : found;
  }
  const parts = spec.split("/");
  const name = spec.startsWith("@") ? parts.slice(0, 2).join("/") : (parts[0] ?? "");
  const found = BY_NAME.get(name);
  return found == null || found === own ? null : found;
}

/** One use of a workspace package by another: `from` uses `to`, at `where`. */
export type Edge = { from: string; to: string; where: string };

/** Each import of one workspace package by another: `from -> to (where)`. */
export function edges(): Edge[] {
  const out: Edge[] = [];
  for (const from of FOLDERS) {
    for (const to of manifestDependencies(from)) {
      if (to !== from) out.push({ from, to, where: `${from}/package.json` });
    }
    for (const file of sources(from)) {
      for (const spec of specifiers(readFileSync(path.join(ROOT, file), "utf8"))) {
        const to = target(file, spec, from);
        if (to != null) out.push({ from, to, where: `${file}: ${spec}` });
      }
    }
  }
  return out;
}
