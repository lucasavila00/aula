// The structural rules of the crates and the packages (AGENTS.md, "Code"):
// - each crate and each workspace package has one line in `IMPORTS` (../imports.ts), with the exact names that it uses:
//   the crates of its Cargo.toml, and the packages of its package.json and of the import lines of its sources. A
//   relative import that leaves its package counts as an import of the package where it lands. A tool (`"all"`) may
//   import any package, and no line names a tool;
// - only a tool reaches into another package by a relative path: the others import its entry;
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
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { parse, type TomlTable, type TomlValue } from "smol-toml";
import { expect, test } from "vitest";

import { KUMO_BODY } from "../../aula-ui/src/kumo.ts";

import { IMPORTS, type Line } from "../imports.ts";
import { BY_NAME, edges, FOLDERS, OUTSIDE, sources } from "../workspace-graph.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const WIT = path.join(ROOT, "crates/aula-engine/wit/engine.wit");

/** The imports of the workspace, read once for every test of the file. */
const EDGES = edges();

const LIST = "IMPORTS (packages/dev-scripts/imports.ts)";

/** Whether the package `folder` is a tool: it can use each package. */
const isTool = (folder: string): boolean => IMPORTS[folder] === "all";

/** One use of a crate or a package by another: by its code, or only by its tests. */
type Use = { from: string; to: string; by: "code" | "tests"; where: string };

/** The two parts of a line for the uses that are decided, and the two for the others: they have the same rules. */
const PARTS = [
  { code: "imports", tests: "tests" },
  { code: "undecided", tests: "undecidedTests" },
] as const;

/** The names in all the parts of `line`. */
const namesOf = (line: Line): string[] =>
  PARTS.flatMap((parts) => [...(line[parts.code] ?? []), ...(line[parts.tests] ?? [])]);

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

/** The dependencies that the root Cargo.toml gives to the crates. */
const SHARED = table(table(parse(readFileSync(path.join(ROOT, "Cargo.toml"), "utf8"))["workspace"])["dependencies"]);

/** The packages that the dependency table `dependencies` names. The key `package` has the name of a package when the
 * crate gives it another one. */
const packagesOf = (dependencies: TomlTable): TomlValue[] =>
  Object.entries(dependencies).map(([key, value]) => table(value)["package"] ?? table(SHARED[key])["package"] ?? key);

/** Each use of one crate of `crates/` by another. A crate that the code uses is not a use of the tests too. */
function crateUses(): Use[] {
  const folders = new Map<TomlValue | null | undefined, string>(
    [...CRATES].map(([folder, cargo]) => [table(cargo["package"])["name"], folder]),
  );
  return [...CRATES].flatMap(([from, cargo]) => {
    const tables = [cargo, ...Object.values(table(cargo["target"])).map(table)];
    const named = (...kinds: string[]): Set<string> =>
      new Set(
        tables
          .flatMap((one) => kinds.flatMap((kind) => packagesOf(table(one[kind]))))
          .flatMap((name) => folders.get(name) ?? []),
      );
    const code = named("dependencies", "build-dependencies");
    const tests = [...named("dev-dependencies")].filter((to) => !code.has(to));
    const where = `${from}/Cargo.toml`;
    return [
      ...[...code].map((to): Use => ({ from, to, by: "code", where })),
      ...tests.map((to): Use => ({ from, to, by: "tests", where })),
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
    add({ ...edge, by: "code" });
  for (const edge of lines) add({ ...edge, by: "tests" });
  for (const edge of all) add({ ...edge, by: "code" });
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

test("each crate and each package has a line in IMPORTS, and each line names folders that exist", () => {
  const folders = [...CRATES.keys(), ...FOLDERS];
  const kind = (folder: string): string => (CRATES.has(folder) ? "crates" : "packages");
  const noLine = folders
    .filter((folder) => IMPORTS[folder] == null)
    .map((folder) => `${folder}: it has no line in ${LIST}. Add "${folder}" with the ${kind(folder)} that it uses.`);
  const noFolder = Object.entries(IMPORTS).flatMap(([from, line]) => {
    const names = line === "all" ? [] : namesOf(line);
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
  expect([...noLine, ...noFolder]).toEqual([]);
});

test("each crate and each package uses only the names of its line in IMPORTS", () => {
  const bad = USES.flatMap(({ from, to, by, where }) => {
    const line = IMPORTS[from];
    // The test above reports a missing line.
    if (line == null || line === "all") return [];
    if (PARTS.some((parts) => line[parts.code]?.includes(to) === true)) return [];
    const kind = CRATES.has(from) ? "crate" : "package";
    const tests = PARTS.find((parts) => line[parts.tests]?.includes(to) === true)?.tests;
    if (tests == null) {
      return [
        `${where}: ${from} uses ${to}, but its line in ${LIST} does not name it. Remove the dependency, or move the shared code to a ${kind} that the line names. Add the name only if this use belongs to the job of ${from}, and say why in the pull request.`,
      ];
    }
    return by === "tests"
      ? []
      : [
          `${where}: ${from} uses ${to} outside its tests, but its line in ${LIST} names it only in "${tests}". Remove the use, or move the name to "imports" if this use belongs to the job of ${from}, and say why in the pull request.`,
        ];
  });
  expect(bad).toEqual([]);
});

test("each name of a line in IMPORTS is used, in the part that names it", () => {
  const bad = Object.entries(IMPORTS).flatMap(([from, line]) => {
    if (line === "all") return [];
    const used = USES.filter((use) => use.from === from);
    const code = used.filter(({ by }) => by === "code").map(({ to }) => to);
    const all = used.map(({ to }) => to);
    const names = namesOf(line);
    const unused = (part: keyof Line, uses: readonly string[], move: string): string[] =>
      (line[part] ?? [])
        .filter((name) => !uses.includes(name))
        .map(
          (name) =>
            `${LIST}: the line of ${from} names ${name} in "${part}", but nothing there uses it. Delete the name.${move}`,
        );
    return [
      ...PARTS.flatMap((parts) => [
        ...unused(parts.code, code, ` If only the tests use it, move it to "${parts.tests}".`),
        ...unused(parts.tests, all, ""),
      ]),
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
  const all = USES.map(({ from, to, by }) => `${from} -> ${to} (${by})`);
  expect(all).toContain("crates/aula-cli -> crates/aula-runtime (code)");
  expect(all).toContain("crates/aula-daemon -> crates/aula-scene (tests)");
  expect(all).toContain("packages/aula-cli -> packages/aula-project (code)");
  expect(all).toContain("packages/aula-player -> packages/aula-project (tests)");
  expect(all).toContain("packages/aula-cloud-client -> packages/aula-engine (code)");
  expect(all).toContain("fixtures -> examples (code)");
});

/** The spec of an import line of `where` (`<file>: <spec>`), or null for a package.json. */
function specOf(where: string): string | null | undefined {
  const at = where.indexOf(": ");
  return at < 0 ? null : where.slice(at + 2);
}

test("only a tool reaches into another package by a relative path", () => {
  const bad = EDGES.filter(
    ({ from, to, where }) => !isTool(from) && to !== OUTSIDE && (specOf(where)?.startsWith(".") ?? false),
  );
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
  const rules = topLevelRules(readFileSync(path.join(ROOT, TAILWIND_ENTRY), "utf8"));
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

test("each Kumo token of the @theme that Kumo's code reads with var() has the same value on the body (ADR 37)", () => {
  // `@layer base` of Kumo's stylesheet sets these tokens on `:root` and wins over `@theme`.
  const bound = [
    ...readFileSync(path.join(ROOT, TAILWIND_ENTRY), "utf8").matchAll(/^\s*(--[\w-]*kumo-[\w-]+):\s*([^;]+);/gm),
  ];
  expect(bound.length).toBeGreaterThan(0);
  const dist = path.join(ROOT, "packages/aula-ui/node_modules/@cloudflare/kumo/dist");
  const code = readdirSync(dist, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".js"))
    .map((file) => readFileSync(path.join(dist, file), "utf8"))
    .join("\n");
  const read = bound.filter(([, token]) => code.includes(`var(${token})`));
  expect(read.map(([, token]) => token)).toEqual(expect.arrayContaining(["--color-kumo-brand", "--color-kumo-danger"]));
  const body = KUMO_BODY.split(" ");
  expect(read.filter(([, token, value]) => !body.includes(`[${token}:${value}]`)).map(([line]) => line.trim())).toEqual(
    [],
  );
  expect(readFileSync(path.join(ROOT, "packages/dev-scripts/build-cloud-images.ts"), "utf8")).toMatch(
    /<body class="[^"]*\$\{KUMO_BODY\}"/,
  );
  for (const page of ["index.html", "lite.html"])
    expect(readFileSync(path.join(ROOT, "packages/aula-player", page), "utf8")).toMatch(
      /<body\s+class="[^"]*%KUMO_BODY%"/,
    );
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
  const wit = readFileSync(WIT, "utf8");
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

/** The module entries of a package: the `.ts` files of the `exports` of its package.json. */
function entries(folder: string): string[] {
  const manifest: unknown = JSON.parse(readFileSync(path.join(ROOT, folder, "package.json"), "utf8"));
  const exported: unknown = typeof manifest === "object" && manifest != null ? Reflect.get(manifest, "exports") : {};
  return Object.values(typeof exported === "object" && exported != null ? exported : {})
    .filter((file): file is string => typeof file === "string" && file.endsWith(".ts"))
    .map((file) => path.join(folder, file));
}

// One Node process requires each entry file: its module graph must not await at the top level.
test("an import of a core package does no async work: no top-level await", { timeout: 10_000 }, () => {
  // A module worker adds its `message` listener when its imports are done. A top-level await
  // under them (the engine's WebAssembly, #384) holds the worker, and the worker loses the
  // first request. Node's require() of an ES module fails on a top-level await anywhere in its
  // module graph (ERR_REQUIRE_ASYNC_MODULE). The engine and any other wasm load on their first
  // use instead.
  const core = ["aula", "aula-engine", "aula-project", "aula-ui", "aula-inertia"].map((name) => `packages/${name}`);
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
