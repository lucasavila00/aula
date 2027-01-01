// The structural rules of the crates and the packages (AGENTS.md, "Code"):
// - each crate and each workspace package has a line in `IMPORTS` (../imports.ts), and uses exactly the names of its line:
//   the crates of its Cargo.toml, and the packages of its package.json and of the import lines of its sources. A
//   relative import that leaves its package counts as an import of the package where it lands. A tool (`"all"`) may
//   import any package, and no line names a tool;
// - each line of `SEPARATE` (../separate.ts), which says why a crate or a package is separate, names one that exists, and
//   each crate and each package of packages/ has a line there;
// - a crate or a package imports only what its kind permits (`kind` in ../separate.ts, ADR 21), and aula imports nothing of
//   aula-cloud. Logic opens nothing outside the process;
// - no package imports a file of another one by a relative path, a tool too: it imports an entry. The lint rule
//   `aula/stay-in-package` (../lint-plugin.ts) finds the other paths, for example that of a file that a script reads;
// - no Rust file of a crate names a file of another crate or package by its path: `include_str!`, `#[path]`, a text with
//   `..`, or a `.join` of a top folder. A crate gets a file of another one from that crate. A file in no package (`target/`,
//   `deploy/`) is free. The check does not see a path that the code puts together from parts;
// - one crate only exports a type with a given name (../rust-types.ts), and one package only (../typescript-types.ts). Each
//   language has its own names: a type of Rust and the TypeScript type made from it have the same one;
// - `env!("AULA_FIXTURES")` (.cargo/config.toml) is a use of `fixtures`, and only a test of a crate can have it;
// - aula's host is in one place (ADR 38): only its constant, the links to the website and the settings name it, and only
//   the manifest and the registry files name its files;
// - an import of a package names an entry of its `exports` (`.`, `./program`): no other subpath;
// - `@beff/aula` holds the global of the open run, private to it: no source of another package
//   reads it. Every other package gets the engine from the bag (`getEngineMemoized` or `getEngine`),
//   and no source imports `engine`, `tts` or `music` from aula-engine;
// - no hand-written TypeScript type or interface mirrors a WIT type: the engine-facing types
//   come only from the jco output of crates/aula-engine/wit/engine.wit. A type that names a class
//   of its file is a wrapper, not a mirror;
// - an import of a core package does no async work: no top-level await in its module graph;
// - packages/ has one stylesheet, the one Tailwind entry of aula-ui (#2156): no second
//   `@import "tailwindcss"`, and the entry holds only `@import`, `@source`, `@theme` and
//   `@custom-variant`, with no selector rules;
// - the cloud app has one palette, Kumo's: no `app-` colour class or colour token;
// - the player imports `@cloudflare/kumo` only in its pages around the video (ADR 37).
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempDisposableSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { parse, type TomlTable, type TomlValue } from "smol-toml";
import { expect, test } from "vitest";

import { ENGINE_WIT, HOSTED_LIST } from "aula-engine/built-files";
import { HOSTED_ORIGIN } from "aula-engine/site";

import { IMPORTS } from "../imports.ts";
import { exportedRustTypes } from "../rust-types.ts";
import { AULA_CLOUD, SEPARATE } from "../separate.ts";
import { exportedTypeScriptTypes } from "../typescript-types.ts";
import { BY_NAME, edges, folderOf, FOLDERS, OUTSIDE, sources } from "../workspace-graph.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** The imports of the workspace, read once for every test of the file. */
const EDGES = edges();

const LIST = "IMPORTS (packages/dev-scripts/imports.ts)";

/** Whether the package `folder` is a tool: it can use each package. */
const isTool = (folder: string): boolean => IMPORTS[folder]?.imports === "all";

/** One use of a crate or a package by another: by its code (`imports`), or only by its tests (`tests`). */
type Use = { from: string; to: string; part: "imports" | "tests"; where: string };

/** The Cargo.toml of each crate, by its folder. */
const CRATES = new Map<string, TomlTable>(
  execFileSync("git", ["ls-files", "--", ":(glob)crates/*/Cargo.toml"], { cwd: ROOT, encoding: "utf8" })
    .split("\n")
    .filter((file) => file !== "")
    .map((file) => [path.dirname(file), parse(readFileSync(path.join(ROOT, file), "utf8"))]),
);

/** The table `value` of a Cargo.toml, empty when the file does not have it. */
function table(value: TomlValue | null | undefined): TomlTable {
  return value != null && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date) ? value : {};
}

/** Each use of one crate of `crates/` by another. A crate that the code uses is not a use of the tests too. */
function crateUses(): Use[] {
  const folders = new Map([...CRATES].map(([folder, cargo]) => [table(cargo["package"])["name"], folder]));
  return [...CRATES].flatMap(([from, cargo]) => {
    const tables = [cargo, ...Object.values(table(cargo["target"])).map(table)];
    const named = (...kinds: string[]): Set<string> =>
      new Set(
        tables
          .flatMap((one) => kinds.flatMap((kind) => Object.keys(table(one[kind]))))
          .flatMap((name) => folders.get(name) ?? []),
      );
    const code = named("dependencies", "build-dependencies");
    const tests = [...named("dev-dependencies")].filter((to) => !code.has(to));
    const where = `${from}/Cargo.toml`;
    return [
      ...[...code].map((to): Use => ({ from, to, part: "imports", where })),
      ...tests.map((to): Use => ({ from, to, part: "tests", where })),
    ];
  });
}

/** The Rust files of the crates, by their paths. */
const RUST = new Map(
  execFileSync("git", ["ls-files", "--", ":(glob)crates/**/*.rs"], { cwd: ROOT, encoding: "utf8" })
    .split("\n")
    .filter((file) => file !== "" && existsSync(path.join(ROOT, file)))
    .map((file) => [file, readFileSync(path.join(ROOT, file), "utf8")]),
);

/** The attribute of an item that only a test build has. An item with `any(test, …)` is in other builds too. */
const ONLY_TESTS = String.raw`#\[cfg\((?:test|all\(test,[^\n]*\))\)\]\n(?: *#\[[^\n]*\]\n)*`;

/** The path, with no `.rs`, of each module file that `file` declares only for the tests. */
function testModules(file: string, text: string): string[] {
  const own = path.basename(file, ".rs");
  const folder = ["lib", "main", "mod"].includes(own) ? path.dirname(file) : file.slice(0, -".rs".length);
  const declared = text.matchAll(new RegExp(String.raw`^${ONLY_TESTS}(?:pub(?:\([a-z]+\))? )?mod (\w+);`, "gm"));
  return [...declared].map(([, name = ""]) => path.join(folder, name));
}

const TEST_MODULES = [...RUST].flatMap(([file, text]) => testModules(file, text));

/** The places in `text` that only a test build has: the modules `mod tests { … }`. rustfmt puts their last line at the
 * start of a line. */
function testParts(text: string): { start: number; end: number }[] {
  const modules = text.matchAll(
    new RegExp(String.raw`^${ONLY_TESTS}(?:pub(?:\([a-z]+\))? )?mod \w+ \{\n[\s\S]*?^\}`, "gm"),
  );
  return [...modules].map((found) => ({ start: found.index, end: found.index + found[0].length }));
}

/** Whether only the tests of its crate have the place `at` of the file `file`. */
function isTestCode(file: string, text: string, at: number): boolean {
  return (
    file.split("/")[2] === "tests" ||
    TEST_MODULES.some((module) => file === `${module}.rs` || file.startsWith(`${module}/`)) ||
    testParts(text).some(({ start, end }) => start <= at && at < end)
  );
}

/** Each use of the fixture videos in the Rust file `file`: the variable `AULA_FIXTURES` of .cargo/config.toml. */
const fixtureUses = (file: string, text: string): Use[] =>
  [...text.matchAll(/\bAULA_FIXTURES\b/g)].map(({ index }) => ({
    from: file.split("/").slice(0, 2).join("/"),
    to: "fixtures",
    part: isTestCode(file, text, index) ? "tests" : "imports",
    where: `${file}:${lineOf(text, index)}`,
  }));

const lineOf = (text: string, at: number): number => text.slice(0, at).split("\n").length;

const FIXTURE_USES = [...RUST].flatMap(([file, text]) => fixtureUses(file, text));

/** Each use of one package by another that is not a tool, at its first import line. A package that only the
 * package.json names is a use of the code. */
function packageUses(): Use[] {
  const uses = new Map<string, Use>();
  const add = (use: Use): void => {
    const key = `${use.from} ${use.to}`;
    if (!uses.has(key)) uses.set(key, use);
  };
  const all = EDGES.filter(({ from, to }) => !isTool(from) && to !== OUTSIDE);
  const lines = all.filter(({ where }) => specOf(where) != null);
  for (const edge of lines.filter(({ from, where }) => !where.startsWith(`${from}/test/`)))
    add({ ...edge, part: "imports" });
  for (const edge of lines) add({ ...edge, part: "tests" });
  for (const edge of all) add({ ...edge, part: "imports" });
  return [...uses.values()];
}

const USES = [...crateUses(), ...FIXTURE_USES, ...packageUses()];

/** The top-level folders that may hold JS and TS code: aula's code, the examples for users, the
 * test fixture videos and the real videos. The root keeps only the config files of its tools. */
const CODE_FOLDERS = ["packages", "examples", "fixtures", "projects"];
const ROOT_CONFIGS = ["oxlint.config.ts", "vitest.config.ts"];

test("JS and TS code lives only in packages/, examples/, fixtures/ and projects/", () => {
  const stray = execFileSync(
    "git",
    ["ls-files", "--", "*.ts", "*.tsx", "*.mts", "*.cts", "*.js", "*.mjs", "*.cjs", "*.jsx"],
    {
      cwd: ROOT,
      encoding: "utf8",
    },
  )
    .split("\n")
    .filter((f) => f !== "" && !ROOT_CONFIGS.includes(f) && !CODE_FOLDERS.includes(f.split("/")[0] ?? ""));
  expect(stray).toEqual([]);
});

test("each line of IMPORTS names folders that exist", () => {
  const folders = [...CRATES.keys(), ...FOLDERS];
  const bad = Object.entries(IMPORTS).flatMap(([from, line]) => {
    const names = line.imports === "all" ? [] : [...line.imports, ...(line.tests ?? [])];
    return [
      ...(folders.includes(from) ? [] : [`${LIST}: ${from} has a line, but no such folder exists. Delete the line.`]),
      ...names
        .filter((to) => !folders.includes(to))
        .map(
          (to) => `${LIST}: the line of ${from} names ${to}, but no such folder exists. Correct or delete the name.`,
        ),
      ...names
        .filter(isTool)
        .map((to) => `${LIST}: the line of ${from} names ${to}, but this is a tool: no line can name it.`),
    ];
  });
  expect(bad).toEqual([]);
});

test("each crate and each package has a line in IMPORTS", () => {
  const bad = [...CRATES.keys(), ...FOLDERS]
    .filter((folder) => IMPORTS[folder] == null)
    .map(
      (folder) =>
        `${folder} has no line in ${LIST}. First ask if it can be a module of a crate or a package that exists. If it cannot, remove each import that does not belong to its job, and add its line: all that it uses, and in "why" the reason for each name.`,
    );
  expect(bad).toEqual([]);
});

test("each line of SEPARATE names a crate or a package that exists", () => {
  const folders = [...CRATES.keys(), ...FOLDERS.filter((folder) => folder.startsWith("packages/"))];
  const bad = Object.keys(SEPARATE)
    .filter((name) => !folders.includes(name))
    .map(
      (name) =>
        `SEPARATE (packages/dev-scripts/separate.ts): ${name} has a line, but no such crate or package exists. Delete the line.`,
    );
  expect(bad).toEqual([]);
});

test("each crate and each package has a line in SEPARATE", () => {
  const bad = [...CRATES.keys(), ...FOLDERS.filter((folder) => folder.startsWith("packages/"))]
    .filter((folder) => SEPARATE[folder] == null)
    .map(
      (folder) =>
        `${folder} has no line in SEPARATE (packages/dev-scripts/separate.ts), so nothing says why it is separate. docs/adr/21-every-boundary-is-chosen.md has the five reasons. If one is true, add the line: it names the programs or the modules, and what goes wrong in one crate. If none is true, make it a module of a crate or a package that uses it, or that it uses.`,
    );
  expect(bad).toEqual([]);
});

test("a crate or a package uses only the names of its line in IMPORTS", () => {
  const bad = USES.flatMap(({ from, to, part, where }) => {
    const line = IMPORTS[from];
    if (line == null || line.imports === "all" || line.imports.includes(to)) return [];
    const kind = CRATES.has(from) ? "crate" : "package";
    if (line.tests?.includes(to) !== true) {
      return [
        `${where}: ${from} uses ${to}, but its line in ${LIST} does not name it. Remove the dependency, or move the shared code to a ${kind} that the line names. Add the name only if this use belongs to the job of ${from}, and give the reason in the "why" of the line.`,
      ];
    }
    return part === "tests"
      ? []
      : [
          `${where}: ${from} uses ${to} outside its tests, but its line in ${LIST} names it only in "tests". Remove the use, or move the name to "imports" if this use belongs to the job of ${from}, and give the reason in the "why" of the line.`,
        ];
  });
  expect(bad).toEqual([]);
});

test("each name of a line in IMPORTS is used, in the part that names it", () => {
  const bad = Object.entries(IMPORTS).flatMap(([from, line]) => {
    const { imports, tests: named } = line;
    if (imports === "all") return [];
    const used = USES.filter((use) => use.from === from);
    const code = used.filter(({ part }) => part === "imports").map(({ to }) => to);
    const all = used.map(({ to }) => to);
    const tests = named ?? [];
    const names = [...imports, ...tests];
    const unused = (part: string, of: readonly string[], uses: readonly string[], move: string): string[] =>
      of
        .filter((name) => !uses.includes(name))
        .map(
          (name) =>
            `${LIST}: the line of ${from} names ${name} in "${part}", but nothing there uses it. Delete the name.${move}`,
        );
    return [
      ...unused("imports", imports, code, ' If only the tests use it, move it to "tests".'),
      ...unused("tests", tests, all, ""),
      ...names
        .filter((name, i) => names.indexOf(name) !== i)
        .map((name) => `${LIST}: the line of ${from} names ${name} two times. Keep one.`),
    ];
  });
  expect(bad).toEqual([]);
});

test("only a tool imports a file that is in no package", () => {
  const bad = EDGES.filter(({ from, to }) => to === OUTSIDE && !isTool(from));
  expect(bad.map(({ where }) => where)).toEqual([]);
});

test("the check sees the uses of the crates and the packages", () => {
  // A guard against a check that passes because it reads nothing.
  const all = USES.map(({ from, to, part }) => `${from} -> ${to} (${part})`);
  expect(all).toContain("crates/aula-cli -> crates/aula-runtime (imports)");
  expect(all).toContain("crates/aula-render -> crates/aula-stage (tests)");
  expect(all).toContain("packages/aula-cli -> packages/aula-project (imports)");
  expect(all).toContain("packages/aula-player -> packages/aula-project (tests)");
  expect(all).toContain("packages/aula-cloud-client -> packages/aula-contract (imports)");
  expect(all).toContain("fixtures -> examples (imports)");
});

/** Why the kinds do not permit that `from` imports `to`. */
function refused(from: string, to: string): string | null | undefined {
  const own = SEPARATE[from]?.kind;
  const used = SEPARATE[to]?.kind;
  const ofAula = !(from in AULA_CLOUD);
  if (ofAula && to in AULA_CLOUD && used !== "library") return "aula imports nothing of aula-cloud";
  if (own === "library" && used !== "library") return "a library imports only libraries";
  if (own === "logic" && used === "app") return "logic imports no app";
  return null;
}

test("a crate or a package imports only what its kind permits", () => {
  const bad = USES.flatMap(({ from, to, where }) => {
    const why = refused(from, to);
    return why == null
      ? []
      : [
          `${where}: ${from} uses ${to}, but ${why}. Move the code that needs it to a crate or a package whose kind permits it (docs/adr/21-every-boundary-is-chosen.md, "The three kinds of code").`,
        ];
  });
  expect(bad).toEqual([]);
});

test("the kinds refuse a wrong import", () => {
  expect(refused("crates/aula-inertia", "crates/aula-contract")).toBe("a library imports only libraries");
  expect(refused("crates/aula-inertia", "crates/aula-cloud-rules")).toBe("a library imports only libraries");
  expect(refused("crates/aula-cloud-rules", "crates/aula-cloud-store")).toBe("logic imports no app");
  expect(refused("crates/aula-contract", "crates/aula-cloud-rules")).toBe("aula imports nothing of aula-cloud");
  expect(refused("crates/aula-cloud-contract", "crates/aula-contract")).toBeNull();
  expect(refused("crates/aula-text-to-words", "crates/aula-timing")).toBe("a library imports only libraries");
  expect(refused("crates/aula-text-to-words", "fixtures")).toBe("a library imports only libraries");
  expect(refused("crates/aula-timing", "crates/aula-cloud-store")).toBe("aula imports nothing of aula-cloud");
  expect(refused("crates/aula-narration", "crates/aula-text-to-words")).toBeNull();
  expect(refused("packages/aula-engine", "packages/aula-ui")).toBe("logic imports no app");
});

/** The parts of Rust's standard library that open the outside, and the clock. It does not see what a crate of crates.io
 * opens. */
const OUTSIDE_CALL =
  /\bstd::(?:fs|net|process|env)\b|\bstd::\{[^;]*\b(?:fs|net|process|env)\b|\b(?:SystemTime|Instant)::now\b/g;

/** The places of `text` that open the outside. A comment is no code. */
const outsideCalls = (text: string): number[] =>
  [...text.replace(/\/\/.*/g, (comment) => " ".repeat(comment.length)).matchAll(OUTSIDE_CALL)].map(
    ({ index }) => index,
  );

test("logic opens nothing outside the process", () => {
  const bad = [...RUST].flatMap(([file, text]) => {
    const [top, name, ...rest] = file.split("/");
    const inside = rest.join("/");
    // Nobody imports an entry file, so it can open the outside.
    const isEntry = ["src/main.rs", "build.rs"].includes(inside) || inside.startsWith("src/bin/");
    if (SEPARATE[`${top}/${name}`]?.kind !== "logic" || isEntry) return [];
    return outsideCalls(text)
      .filter((at) => !isTestCode(file, text, at))
      .map(
        (at) =>
          `${file}:${lineOf(text, at)}: logic opens nothing outside the process. Take the value from the caller, or move this code to an app (docs/adr/21-every-boundary-is-chosen.md, "The three kinds of code").`,
      );
  });
  expect(bad).toEqual([]);
});

test("the check of the logic sees each form of a call", () => {
  const seen = (text: string): number => outsideCalls(text).length;
  expect(seen('std::fs::read("a")')).toBe(1);
  expect(seen("use std::{\n    collections::BTreeMap,\n    env,\n};")).toBe(1);
  expect(seen("let now = SystemTime::now();")).toBe(1);
  expect(seen("// It does not call std::fs.\nuse std::collections::BTreeMap;")).toBe(0);
});

/** The spec of an import line of `where` (`<file>: <spec>`), or null for a package.json. */
function specOf(where: string): string | null | undefined {
  const at = where.indexOf(": ");
  return at < 0 ? null : where.slice(at + 2);
}

test("no package imports a file of another one by a relative path", () => {
  const bad = EDGES.filter(({ to, where }) => to !== OUTSIDE && (specOf(where)?.startsWith(".") ?? false));
  expect(bad.map(({ where }) => where)).toEqual([]);
});

/** The crates and the packages, and the top folders that have them. */
const PLACES = [...CRATES.keys(), ...FOLDERS];
const TOP_FOLDERS = ["crates", ...CODE_FOLDERS];

/** Each path in the Rust file `file` that names a file of another crate or package. */
function otherPlaces(file: string, text: string): string[] {
  const own = file.split("/").slice(0, 2).join("/");
  const leaves = (from: string, to: string): boolean => {
    const at = path.join(from, to);
    const place = folderOf(at, PLACES);
    return place == null ? TOP_FOLDERS.includes(at) : place !== own;
  };
  const found: { at: number; to: string }[] = [];
  // From the folder of the file.
  for (const { index, 1: to = "" } of text.matchAll(
    /(?:\binclude(?:_str|_bytes)?!\s*\(\s*|#\[path\s*=\s*)"([^"\n]+)"/g,
  ))
    if (leaves(path.dirname(file), to)) found.push({ at: index, to });
  // From the folder of the crate: a text such as "../../fixtures/a.ts", or "{}/../../fixtures/a.ts" in `format!`.
  for (const { index, 1: to = "" } of text.matchAll(/"(?:\{\w*\})?\/?(\.\.(?:\/[^"\n]*)?)"/g)) {
    // A text with no folder of the repository is also in code that is not about the repository.
    const isOfCrates = path.join(own, to) !== "crates" || nearManifestDir(text, index);
    if (isOfCrates && leaves(own, to)) found.push({ at: index, to });
  }
  // From the root of the repository. A crate can have a folder with the same name.
  for (const { index, 1: to = "" } of text.matchAll(/\.join\(\s*"([^"\n]+)"/g)) {
    const top = to.split("/")[0] ?? "";
    if (TOP_FOLDERS.includes(top) && !existsSync(path.join(ROOT, own, top))) found.push({ at: index, to });
  }
  return found.map(({ at, to }) => `${file}:${lineOf(text, at)}: ${to}`);
}

/** Whether the statement at the place `at` of `text` has the folder of the crate. */
function nearManifestDir(text: string, at: number): boolean {
  const start = text.lastIndexOf(";", at) + 1;
  const end = text.indexOf(";", at);
  return text.slice(start, end < 0 ? text.length : end).includes("CARGO_MANIFEST_DIR");
}

test("no Rust file names a file of another crate or package by its path", () => {
  const bad = [...RUST].flatMap(([file, text]) => otherPlaces(file, text));
  expect(
    bad,
    'A crate gets a file of another one from that crate: a `pub const` or a module behind its feature `test-support`. A test finds the fixture videos with `env!("AULA_FIXTURES")`.',
  ).toEqual([]);
});

/** An error for each name of a type that more than one `kind` exports. `exported` has the place of each type, by its name, for
 * each crate or package. */
function sharedNames(kind: "crate" | "package", exported: ReadonlyMap<string, ReadonlyMap<string, string>>): string[] {
  const owners = new Map<string, string[]>();
  for (const [owner, types] of exported)
    for (const [name, at] of types) owners.set(name, [...(owners.get(name) ?? []), `${owner} (${at})`]);
  const passes = kind === "crate" ? "pub use" : "export … from";
  return [...owners]
    .filter(([, all]) => all.length > 1)
    .map(
      ([name, all]) =>
        `${all.join(" and ")} export a type with the name ${name}. If they are the same thing, keep it in one ${kind}, and the other one imports it. If they are different things, give each one a name that says what it is, such as LogLine and ScriptLine. If one is the "${passes}" of the other, delete it: the caller imports the type from its ${kind}.`,
    );
}

test("one crate only exports a type with a given name", () => {
  expect(sharedNames("crate", exportedRustTypes(RUST, [...CRATES.keys()]))).toEqual([]);
});

test("the check of the names sees each type that another crate can reach", () => {
  const own = [...(exportedRustTypes(RUST, [...CRATES.keys()]).get("crates/aula-cloud-rules") ?? [])].map(
    ([name]) => name,
  );
  // From a `pub mod`, a `pub use` of a private module, and a `macro_rules!`.
  expect(own).toEqual(expect.arrayContaining(["CommitId", "ChangesOf", "Right"]));
  const library = [
    "mod log;",
    "pub mod deep { pub mod er { pub type Alias = [u8; 2]; } }",
    "pub use log::{Line, inner::{self, Kind as LogKind}};",
    'pub const TEXT: &str = r#"pub struct InText;"#; // pub struct InComment;',
    "data! { #[derive(Debug)] pub struct InMacro<T> { pub items: Vec<T> } }",
    "pub(crate) struct Inside;",
    "#[cfg(test)]",
    "mod tests { pub struct InTests; }",
    "pub trait Last {}",
  ];
  const files = new Map([
    ["crates/one/src/lib.rs", library.join("\n")],
    ["crates/one/src/log.rs", "pub mod inner;\npub struct Line { n: u8 }\npub struct Hidden;"],
    ["crates/one/src/log/inner.rs", "pub enum Kind { A }"],
    ["crates/two/src/lib.rs", "pub use one::Line;\npub use std::path::Path;\npub union Kind { a: u8 }"],
  ]);
  const types = exportedRustTypes(files, ["crates/one", "crates/two"]);
  expect(types.get("crates/one")).toEqual(
    new Map([
      ["Alias", "crates/one/src/lib.rs:2"],
      ["InMacro", "crates/one/src/lib.rs:5"],
      ["Kind", "crates/one/src/log/inner.rs:1"],
      ["Last", "crates/one/src/lib.rs:9"],
      ["Line", "crates/one/src/log.rs:2"],
      ["LogKind", "crates/one/src/log/inner.rs:1"],
    ]),
  );
  const errors = sharedNames("crate", types);
  expect(errors).toHaveLength(2);
  expect(errors[1]).toContain(
    "crates/one (crates/one/src/log/inner.rs:1) and crates/two (crates/two/src/lib.rs:3) export a type with the name Kind.",
  );
  expect(errors[0]).toContain(
    "crates/one (crates/one/src/log.rs:2) and crates/two (crates/two/src/lib.rs:1) export a type with the name Line.",
  );
});

test("one package only exports a type with a given name", { timeout: 10_000 }, () => {
  const packages = FOLDERS.filter((folder) => folder.startsWith("packages/"));
  expect(sharedNames("package", exportedTypeScriptTypes(ROOT, packages))).toEqual([]);
});

test("the check of the names sees each type that another package can import", { timeout: 10_000 }, () => {
  using folder = mkdtempDisposableSync(path.join(tmpdir(), "aula-names-"));
  const root = realpathSync(folder.path);
  const files = {
    "one/package.json":
      '{ "name": "one", "private": true, "exports": { ".": "./index.ts", "./log": { "default": "./log.ts" } } }',
    "one/index.ts": "interface Hidden { a: 1 }\nexport class Made { h: Hidden | null = null }\nexport const Value = 1;",
    "one/log.ts": "\nexport type Line = string;\nexport interface Kind { a: 1 }",
    "two/package.json": '{ "name": "two", "private": true, "exports": { ".": "./index.ts" } }',
    "two/index.ts": 'export type { Line } from "one/log";\nexport type Value = 1;\nexport * from "one";',
    "npm/package.json": '{ "name": "npm", "exports": { ".": "./index.ts", "./types": "./index.d.ts" } }',
    "npm/index.ts": 'export type { Line } from "one/log";\nexport type Kind = 2;',
  };
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }
  mkdirSync(path.join(root, "node_modules"));
  symlinkSync(path.join(root, "one"), path.join(root, "node_modules/one"));
  const types = exportedTypeScriptTypes(root, ["one", "two", "npm"]);
  expect(types).toEqual(
    new Map([
      ["one", new Map(Object.entries({ Made: "one/index.ts:2", Line: "one/log.ts:2", Kind: "one/log.ts:3" }))],
      ["two", new Map(Object.entries({ Line: "two/index.ts:1", Value: "two/index.ts:2", Made: "two/index.ts" }))],
      // A package on npm can pass a type along.
      ["npm", new Map([["Kind", "npm/index.ts:2"]])],
    ]),
  );
  const errors = sharedNames("package", types);
  expect(errors).toHaveLength(3);
  expect(errors[1]).toBe(
    'one (one/log.ts:2) and two (two/index.ts:1) export a type with the name Line. If they are the same thing, keep it in one package, and the other one imports it. If they are different things, give each one a name that says what it is, such as LogLine and ScriptLine. If one is the "export … from" of the other, delete it: the caller imports the type from its package.',
  );
});

test("only the tests of a crate use AULA_FIXTURES", () => {
  const bad = FIXTURE_USES.filter(({ part }) => part === "imports");
  expect(
    bad.map(({ where }) => where),
    "aula-voice builds crates of this repository with no .cargo/config.toml, so only a test can use AULA_FIXTURES.",
  ).toEqual([]);
});

test("the check of the Rust files sees each kind of path", () => {
  const file = "crates/aula-media/src/clip.rs";
  const seen = (text: string): number => otherPlaces(file, text).length;
  for (const wrong of [
    'include_str!("../../aula-cdn/hosted.tsv")',
    'include_bytes!(\n    "../../../fixtures/embed-clip/clips/demo.mp4"\n)',
    '#[path = "../../aula-cdn/src/lib.rs"]\nmod cdn;',
    'Path::new(env!("CARGO_MANIFEST_DIR")).join("../../packages/aula-cli/package.json")',
    'format!("{}/../../fixtures/{name}", env!("CARGO_MANIFEST_DIR"))',
    'concat!(env!("CARGO_MANIFEST_DIR"), "/../aula-cdn/hosted.tsv")',
    'Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join(name)',
    'const LIST: &str = "../../crates/aula-cdn/hosted.tsv";',
    'root().join("fixtures")',
    'root().join("crates/aula-cdn/hosted.tsv")',
  ])
    expect([wrong, seen(wrong)]).toEqual([wrong, 1]);
  for (const right of [
    'include_str!("../tests/data/a.tsv")',
    'include_str!("../../../deploy/one-vm/compose.yaml")',
    'Path::new(env!("CARGO_MANIFEST_DIR")).join("../../target/aula")',
    'for other in ["", ".", "..", "../data"] {}',
  ])
    expect([right, seen(right)]).toEqual([right, 0]);
  const parts = (at: string, text: string): string[] => fixtureUses(at, text).map(({ part }) => part);
  const use = 'env!("AULA_FIXTURES")';
  expect(parts(file, `fn a() { ${use} }\n\n#[cfg(test)]\nmod tests {\n    ${use}\n}\n\nfn b() { ${use} }\n`)).toEqual([
    "imports",
    "tests",
    "imports",
  ]);
  expect(parts(file, `#[cfg(any(test, feature = "test-support"))]\nmod a {\n    ${use}\n}\n`)).toEqual(["imports"]);
  expect(parts("crates/aula-media/tests/a.rs", use)).toEqual(["tests"]);
  expect(testModules("crates/a/src/lib.rs", '#[cfg(all(test, target_os = "linux"))]\nmod peaks;\nmod b;\n')).toEqual([
    "crates/a/src/peaks",
  ]);
  // A guard against a check that reads nothing.
  expect(FIXTURE_USES.map(({ from }) => from)).toContain("crates/aula-runtime");
});

/** The files that may name aula's host: the constant, the links to the website of the videos (each one is
 * `<origin>/en/`, `/pt-br/` or `/es/`), and the config files of the frontend server of aula-cloud, which has no built-in
 * value for its setting `cdnUrl` (ADR 76). */
const METHOD = "packages/aula-method/METHOD.md";
const MAY_NAME_THE_HOST = [
  "crates/aula-cdn/src/lib.rs",
  METHOD,
  "crates/aula-cloud-bff/example/aula-cloud-bff.jsonc",
  "deploy/one-vm/aula-cloud-bff.jsonc",
  "compose.yaml",
];
/** The files that may name a file of the host: the manifest and the registry files. */
const MAY_NAME_A_FILE = [
  "crates/aula-cdn/hosted.tsv",
  "crates/aula-voices/src/voices.rs",
  "crates/aula-voices/src/text_models.rs",
  "crates/aula-sound/src/library.rs",
];

/** The text of each file in Git, with no CHANGELOG.md and no binary file. */
function trackedTexts(): Map<string, string> {
  const files = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8", maxBuffer: 2 ** 28 }).split(
    "\0",
  );
  const texts = files
    .filter((file) => file !== "" && !file.endsWith("CHANGELOG.md") && existsSync(path.join(ROOT, file)))
    .map((file): [string, string] => [file, readFileSync(path.join(ROOT, file), "utf8")]);
  return new Map(texts.filter(([, text]) => !text.includes("\0")));
}

test("aula's host and its files are named in one place (ADR 38)", () => {
  const texts = trackedTexts();
  const host = new URL(HOSTED_ORIGIN).host;
  const naming = [...texts].filter(([, text]) => text.includes(host)).map(([file]) => file);
  expect(naming.filter((file) => !MAY_NAME_THE_HOST.includes(file))).toEqual([]);
  const links = (texts.get(METHOD) ?? "").split(host).slice(1);
  expect(links.filter((rest) => !/^\/(?:en|pt-br|es)\//.test(rest))).toEqual([]);

  const rows = readFileSync(HOSTED_LIST, "utf8")
    .split("\n")
    .slice(1)
    .filter((row) => row !== "")
    .map((row) => row.split("\t"));
  const hashes = new Set(rows.map(([, sha256 = ""]) => sha256));
  // A key with no SHA-256 in it.
  const keys = rows.map(([key = ""]) => key).filter((key) => !/[0-9a-f]{64}/.test(key));
  const files = [...texts].filter(
    ([, text]) =>
      [...text.matchAll(/(?=([0-9a-f]{64}))/g)].some(([, hash = ""]) => hashes.has(hash)) ||
      keys.some((key) => text.includes(key)),
  );
  expect(files.map(([file]) => file).filter((file) => !MAY_NAME_A_FILE.includes(file))).toEqual([]);
  // A guard against a check that reads nothing.
  expect(files.map(([file]) => file)).toContain(MAY_NAME_A_FILE[0]);
});

/** The names that the import lines of `text` take from the module `module`. */
function namesFrom(text: string, module: string): string[] {
  const lines = text.matchAll(/^\s*(?:import|export)\s+(?:type\s+)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/gm);
  return [...lines]
    .filter((m) => m[2] === module)
    .flatMap((m) => (m[1] ?? "").split(","))
    .map(
      (name) =>
        name
          .replace(/^\s*type\s+/, "")
          .split(/\s+as\s+/)[0]
          ?.trim() ?? "",
    )
    .filter((name) => name !== "");
}

/** The entry of the one Tailwind build of the repository (#2156). */
const TAILWIND_ENTRY = "packages/aula-ui/src/app.css";

/** The top-level rules of a stylesheet: each at-rule statement or block, without its nested
 * rules, comments or strings. */
function topLevelRules(css: string): string[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules: string[] = [];
  let depth = 0;
  let start = 0;
  let quote: string | null | undefined = null;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quote != null) {
      if (char === "\\") i++;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === "{") {
      if (depth === 0) rules.push(text.slice(start, i).trim());
      depth++;
      start = i + 1;
    } else if (char === "}") {
      depth--;
      if (depth === 0) start = i + 1;
    } else if (char === ";" && depth === 0) {
      const rule = text.slice(start, i).trim();
      if (rule !== "") rules.push(rule);
      start = i + 1;
    }
  }
  return rules.filter((rule) => rule !== "");
}

test("packages/ has one stylesheet: the Tailwind entry, with no selector rules", () => {
  const files = execFileSync("git", ["ls-files", "--", "*.css"], { cwd: ROOT, encoding: "utf8" })
    .split("\n")
    .filter((file) => file.startsWith("packages/"));
  expect(files).toEqual([TAILWIND_ENTRY]);
  const rules = topLevelRules(readFileSync(new URL(import.meta.resolve("aula-ui/tailwind.css")), "utf8"));
  expect(rules.length).toBeGreaterThan(0);
  expect(rules.filter((rule) => !/^@(?:import|source|theme|custom-variant)\b/.test(rule))).toEqual([]);
  expect(rules).toContain('@import "tailwindcss"');
  expect(topLevelRules('a { color: red; } @import "tailwindcss";')).toEqual(["a", '@import "tailwindcss"']);
  expect(topLevelRules('/* x */ @theme { --x: 1px; } @source "a";')).toEqual(["@theme", '@source "a"']);
});

test('packages/ has one @import "tailwindcss"', () => {
  const run = spawnSync(
    "git",
    ["grep", "-n", "-E", "^[[:space:]]*@import[[:space:]]+[\"']tailwindcss[\"']", "--", "packages/"],
    {
      cwd: ROOT,
      encoding: "utf8",
    },
  );
  expect(run.error).toBeUndefined();
  const lines = run.stdout.split("\n").filter((line) => line !== "");
  expect(lines).toHaveLength(1);
  expect(lines[0]).toMatch(new RegExp(`^${TAILWIND_ENTRY}:\\d+:@import "tailwindcss";$`));
  expect(run.status).toBe(0);
});

test("the cloud app has one palette: no app- colour class or token in packages/", () => {
  // A class with no token makes no CSS and no error: Kumo's tokens are the colours of the cloud app.
  const pattern =
    "(^|[^-[:alnum:]_])(text|bg|border|outline|ring|fill|stroke|shadow|divide|decoration|accent|caret|from|via|to|placeholder)(-[a-z]+)?-app-|--color-app[-]";
  const run = spawnSync("git", ["grep", "-n", "-E", "-e", pattern, "--", "packages/"], {
    cwd: ROOT,
    encoding: "utf8",
  });
  expect(run.error).toBeUndefined();
  expect(run.stdout.split("\n").filter((line) => line !== "")).toEqual([]);
  // git grep exits with 1 when nothing matches, and with 2 or more on an error.
  expect(run.status).toBe(1);
});

test("the player imports Kumo only in its pages around the video, not in the box of the video (ADR 37)", () => {
  const run = spawnSync("git", ["grep", "-l", "-F", "@cloudflare/kumo", "--", "packages/aula-player/src"], {
    cwd: ROOT,
    encoding: "utf8",
  });
  expect(run.error).toBeUndefined();
  const files = run.stdout.split("\n").filter((line) => line !== "");
  // `settings.tsx` has the settings menu, which is in the box of the video.
  const bad = files.filter(
    (file) => !file.startsWith("packages/aula-player/src/pages/") || file.endsWith("/settings.tsx"),
  );
  expect(bad).toEqual([]);
  // A guard against a check that reads nothing.
  expect(files).toContain("packages/aula-player/src/pages/side.tsx");
});

test("the body of each page has the Kumo tokens of `KUMO_BODY` (ADR 37)", () => {
  expect(readFileSync(new URL(import.meta.resolve("aula-cloud-client/documents")), "utf8")).toMatch(
    /<body class="[^"]*\$\{KUMO_BODY\}"/,
  );
  for (const page of [
    import.meta.resolve("@beff/aula-player/index.html"),
    import.meta.resolve("@beff/aula-player/lite.html"),
  ])
    expect(readFileSync(new URL(page), "utf8")).toMatch(/<body\s+class="[^"]*%KUMO_BODY%"/);
});

test("only @beff/aula holds the global of a run: no other source imports engine, tts or music", () => {
  // Each other package gets the engine from the bag, with `getEngineMemoized` or `getEngine`.
  const held = new Set(["engine", "tts", "music"]);
  const bad = FOLDERS.filter((folder) => folder.startsWith("packages/") && folder !== "packages/aula-engine")
    .flatMap(sources)
    .filter((file) => file.includes(`${path.sep}src${path.sep}`))
    .filter((file) => namesFrom(readFileSync(path.join(ROOT, file), "utf8"), "aula-engine").some((n) => held.has(n)));
  expect(bad).toEqual([]);
  // A guard against a check that reads nothing.
  expect(namesFrom('import { type A, engine as e } from "aula-engine";', "aula-engine")).toEqual(["A", "engine"]);
});

/** The `exports` keys of the package.json of a package. */
function exportKeys(folder: string): string[] {
  const manifest: unknown = JSON.parse(readFileSync(path.join(ROOT, folder, "package.json"), "utf8"));
  const exported: unknown = typeof manifest === "object" && manifest != null ? Reflect.get(manifest, "exports") : null;
  return typeof exported === "object" && exported != null ? Object.keys(exported) : ["."];
}

test("an import of a package names an entry that the package exports", () => {
  const names = new Map([...BY_NAME].map(([name, folder]) => [folder, name]));
  const bad = EDGES.filter(({ to, where }) => {
    const spec = specOf(where);
    const name = names.get(to);
    if (spec == null || spec.startsWith(".") || name == null) return false;
    const entry = `.${spec.slice(name.length).split("?")[0] ?? ""}`;
    return !exportKeys(to).includes(entry);
  });
  expect(bad.map(({ where }) => where)).toEqual([]);
});

function pascal(kebab: string): string {
  return kebab
    .split("-")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join("");
}

/** The names of the classes that `text` declares. */
function classesOf(text: string): string[] {
  return [...text.matchAll(/^\s*(?:export\s+)?class\s+([A-Z][A-Za-z0-9]*)/gm)].flatMap((c) => c[1] ?? []);
}

test("no hand-written type mirrors a WIT type", () => {
  const wit = readFileSync(ENGINE_WIT, "utf8");
  const names = new Set(
    [...wit.matchAll(/^\s*(?:record|variant|enum|flags|resource)\s+([a-z0-9-]+)/gm)].map((m) => pascal(m[1] ?? "")),
  );
  const bad: string[] = [];
  const files = sources("packages").filter((f) => f.endsWith(".ts"));
  for (const file of files) {
    const text = readFileSync(path.join(ROOT, file), "utf8");
    // A type that names a hand-written class of the same file (`type Brace = BraceMobject;`) wraps the engine
    // handle; it does not mirror the WIT type.
    const classes = new Set(classesOf(text));
    for (const m of text.matchAll(
      /^\s*(?:export\s+)?(?:declare\s+)?(?:type\s+([A-Z][A-Za-z0-9]*)\s*(?:<[^>]*>)?\s*=\s*([A-Za-z0-9]+;)?|interface\s+([A-Z][A-Za-z0-9]*)\b)/gm,
    )) {
      const name = m[1] ?? m[3] ?? "";
      if (classes.has(m[2]?.slice(0, -1) ?? "")) continue;
      if (names.has(name)) bad.push(`${file}: ${name}`);
    }
  }
  expect(bad).toEqual([]);
});

/** The module entries of a package: the `.ts` files of the `exports` of its package.json. A `.d.ts` file has no code. */
function entries(folder: string): string[] {
  const manifest: unknown = JSON.parse(readFileSync(path.join(ROOT, folder, "package.json"), "utf8"));
  const exported: unknown = typeof manifest === "object" && manifest != null ? Reflect.get(manifest, "exports") : {};
  return Object.values(typeof exported === "object" && exported != null ? exported : {})
    .filter((file): file is string => typeof file === "string" && /(?<!\.d)\.ts$/.test(file))
    .map((file) => path.join(folder, file));
}

// One Node process requires each entry file: its module graph must not await at the top level.
test("an import of a core package does no async work: no top-level await", { timeout: 10_000 }, () => {
  // A module worker adds its `message` listener when its imports are done. A top-level await
  // under them (the engine's WebAssembly, #384) holds the worker, and the worker loses the
  // first request. Node's require() of an ES module fails on a top-level await anywhere in its
  // module graph (ERR_REQUIRE_ASYNC_MODULE). The engine and any other wasm load on their first
  // use instead.
  const core = ["aula", "aula-engine", "aula-inertia", "aula-project", "aula-ui", "aula-voice"].map(
    (name) => `packages/${name}`,
  );
  const files = core.flatMap(entries);
  expect(files).toContain("packages/aula/src/index.ts");
  expect(files).toContain("packages/aula-project/src/index.ts");
  const probe = [
    "const bad = [];",
    "for (const file of process.argv.slice(1)) {",
    "  try {",
    "    require(file);",
    "  } catch (error) {",
    "    const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);",
    '    bad.push({ file, message: text.split("\\n").find((line) => line.includes("Error")) ?? text });',
    "  }",
    "}",
    "process.stdout.write(JSON.stringify(bad));",
  ].join("\n");
  const run = spawnSync(process.execPath, ["-e", probe, ...files.map((file) => path.join(ROOT, file))], {
    cwd: ROOT,
    encoding: "utf8",
  });
  if (run.status !== 0) throw new Error(run.stderr);
  const bad: { file: string; message: string }[] = JSON.parse(run.stdout);
  expect(bad).toEqual([]);
});
