// The structural rules of the crates and the packages (AGENTS.md, "Code"):
// - each crate and each workspace package has a line in `IMPORTS` (../imports.ts), and uses exactly the names of its line:
//   the crates of its Cargo.toml, and the packages of its package.json and of the import lines of its sources. A
//   relative import that leaves its package counts as an import of the package where it lands. A tool (`"all"`) may
//   import any package, and no line names a tool;
// - each line of `SEPARATE` (../separate.ts), which says why a crate or a package is separate, names one that exists, and
//   each crate and each package of packages/ has a line there;
// - no package imports a file of another one by a relative path, a tool too: it imports an entry. The lint rule
//   `aula/stay-in-package` (../lint-plugin.ts) finds the other paths, for example that of a file that a script reads;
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
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { parse, type TomlTable, type TomlValue } from "smol-toml";
import { expect, test } from "vitest";

import { ENGINE_WIT } from "aula-engine/built-files";

import { IMPORTS } from "../imports.ts";
import { SEPARATE } from "../separate.ts";
import { BY_NAME, edges, FOLDERS, OUTSIDE, sources } from "../workspace-graph.ts";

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

const USES = [...crateUses(), ...packageUses()];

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
        `${folder} has no line in SEPARATE (packages/dev-scripts/separate.ts), so nothing says why it is separate. docs/adr/21-every-boundary-is-chosen.md has the four reasons. If one is true, add the line: it names the programs or the modules, and what goes wrong in one crate. If none is true, make it a module of a crate or a package that uses it, or that it uses.`,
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

/** The spec of an import line of `where` (`<file>: <spec>`), or null for a package.json. */
function specOf(where: string): string | null | undefined {
  const at = where.indexOf(": ");
  return at < 0 ? null : where.slice(at + 2);
}

test("no package imports a file of another one by a relative path", () => {
  const bad = EDGES.filter(({ to, where }) => to !== OUTSIDE && (specOf(where)?.startsWith(".") ?? false));
  expect(bad.map(({ where }) => where)).toEqual([]);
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
  const core = ["aula", "aula-engine", "aula-project", "aula-ui"].map((name) => `packages/${name}`);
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
