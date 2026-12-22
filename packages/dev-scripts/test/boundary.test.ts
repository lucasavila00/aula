// The structural rules of the JS monorepo (AGENTS.md, "Code"):
// - each workspace package has one layer: shell, core, userspace or tooling;
// - imports go down only. A package may import only the layers that `MAY_IMPORT` gives, from the
//   `@beff/*` and other workspace dependencies of its package.json and from the import lines of
//   its sources. A relative import that leaves its package counts as an import of the package
//   where it lands. Tooling may import any package, and no other package imports tooling;
// - only tooling reaches into another package by a relative path: the others import its entry;
// - an import of a package names an entry of its `exports` (`.`, `./node`): no other subpath;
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
// - the player imports `@cloudflare/kumo` only in its pages around the video (ADR 37);
// - the aula-cloud Worker imports the cloud component of aula-engine (`aula-engine/cloud`) and
//   its helpers that load no engine, never the whole engine (#2261).
import { execFileSync, spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

import { KUMO_BODY } from "../../aula-ui/src/kumo.ts";

import { BY_NAME, edges, FOLDERS, OUTSIDE, sources } from "../workspace-graph.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const WIT = path.join(ROOT, "crates/aula-engine/wit/engine.wit");

/** The imports of the workspace, read once for every test of the file. */
const EDGES = edges();

type Layer = "shell" | "core" | "userspace" | "tooling";

/** The layer of each workspace package, by its folder. A new package needs a row here. */
const LAYERS: Readonly<Record<string, Layer>> = {
  "packages/aula-cli": "shell",
  "packages/aula-player": "shell",
  "packages/aula-cloud": "shell",
  "packages/aula-cloud-worker": "shell",
  "packages/aula-cloud-client": "shell",
  "packages/aula-cloud-core": "core",
  "packages/aula-homepage": "shell",
  "packages/aula": "core",
  "packages/aula-engine": "core",
  "packages/aula-voice": "core",
  "packages/aula-music": "core",
  "packages/aula-video": "core",
  "packages/aula-project": "core",
  "packages/aula-ui": "core",
  "packages/aula-inertia": "core",
  "packages/aula-method": "userspace",
  "examples/example-kit": "userspace",
  "projects/en": "userspace",
  "projects/pt-br": "userspace",
  "projects/es": "userspace",
  fixtures: "userspace",
  "packages/dev-scripts": "tooling",
  "packages/web-tests": "tooling",
  "packages/tts-tests": "tooling",
  "packages/aula-storybook": "tooling",
};

/** The layers that each layer may import, besides its own package. */
const MAY_IMPORT: Readonly<Record<Layer, readonly Layer[]>> = {
  shell: ["core"],
  core: ["core"],
  userspace: ["core", "userspace"],
  tooling: ["shell", "core", "userspace", "tooling"],
};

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

test("each workspace package has a layer", () => {
  expect(FOLDERS.filter((folder) => LAYERS[folder] == null)).toEqual([]);
});

test("imports go down only: shells import core, core imports only core, nothing imports tooling", () => {
  const bad = EDGES.flatMap(({ from, to, where }) => {
    const a = LAYERS[from];
    const b = LAYERS[to];
    if (a == null) return [];
    if (to === OUTSIDE) return a === "tooling" ? [] : [`${where} (a ${a} package imports a file in no package)`];
    if (b == null) return [];
    return MAY_IMPORT[a].includes(b) ? [] : [`${where} (${a} imports ${b} ${to})`];
  });
  expect(bad).toEqual([]);
});

test("the check sees the imports of the packages", () => {
  // A guard against a check that passes because it reads nothing.
  const all = EDGES.map(({ from, to }) => `${from} -> ${to}`);
  expect(all).toContain("packages/aula-cli -> packages/aula-voice");
  expect(all).toContain("packages/aula-cli -> packages/aula-video");
  expect(all).toContain("packages/aula-player -> packages/aula-project");
  expect(all).toContain("packages/aula-cloud-client -> packages/aula-cloud-core");
  expect(all).toContain("packages/aula-cloud-worker -> packages/aula-cloud-core");
  expect(all).toContain("packages/aula-cloud -> packages/aula-cloud-core");
  expect(all).toContain("fixtures -> examples/example-kit");
});

test("aula-cloud-client imports no file of aula-cloud-worker", () => {
  const bad = EDGES.filter(
    ({ from, to }) => from === "packages/aula-cloud-client" && to === "packages/aula-cloud-worker",
  );
  expect(bad.map(({ where }) => where)).toEqual([]);
});

test("aula-cloud imports no file of aula-cloud-worker", () => {
  const bad = EDGES.filter(({ from, to }) => from === "packages/aula-cloud" && to === "packages/aula-cloud-worker");
  expect(bad.map(({ where }) => where)).toEqual([]);
});

/** The spec of an import line of `where` (`<file>: <spec>`), or null for a package.json. */
function specOf(where: string): string | null | undefined {
  const at = where.indexOf(": ");
  return at < 0 ? null : where.slice(at + 2);
}

/** What aula-cloud-worker may import of aula-engine: the cloud component, and the types and
 * helpers that load no engine. */
const WORKER_ENGINE_ENTRIES = [
  "aula-engine/cloud",
  "aula-engine/errors",
  "aula-engine/capability",
  "aula-engine/run-storage",
  "aula-engine/page-tokens",
  "aula-engine/mark",
];

test("the aula-cloud Worker loads the cloud component, never the whole engine", () => {
  const specs = EDGES.filter(({ from, to }) => from === "packages/aula-cloud-worker" && to === "packages/aula-engine")
    .map(({ where }) => specOf(where))
    .filter((spec) => spec != null);
  expect(specs).toContain("aula-engine/cloud");
  expect(specs.filter((spec) => !WORKER_ENGINE_ENTRIES.includes(spec))).toEqual([]);
});

test("only tooling reaches into another package by a relative path", () => {
  const bad = EDGES.filter(
    ({ from, to, where }) => LAYERS[from] !== "tooling" && to !== OUTSIDE && (specOf(where)?.startsWith(".") ?? false),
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
  expect(readFileSync(path.join(ROOT, "packages/aula-cloud-worker/src/inertia.ts"), "utf8")).toMatch(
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
  const allClasses = new Set(files.flatMap((file) => classesOf(readFileSync(path.join(ROOT, file), "utf8"))));
  for (const file of files) {
    const text = readFileSync(path.join(ROOT, file), "utf8");
    // A type that names a hand-written class (`type Mobject = MobjectClass;`, of the same file or
    // imported under another name: `type Mobject as MobjectClass`) wraps the engine handle; it
    // does not mirror the WIT type.
    const classes = new Set([
      ...classesOf(text),
      ...[...text.matchAll(/\b([A-Z][A-Za-z0-9]*) as ([A-Z][A-Za-z0-9]*)\b/g)]
        .filter((i) => allClasses.has(i[1] ?? ""))
        .map((i) => i[2]),
    ]);
    for (const m of text.matchAll(
      /^\s*(?:export\s+)?(?:declare\s+)?(?:type\s+([A-Z][A-Za-z0-9]*)\s*(?:<[^>]*>)?\s*=\s*([A-Za-z0-9]+;)?|interface\s+([A-Z][A-Za-z0-9]*)\b)/gm,
    )) {
      const name = m[1] ?? m[3] ?? "";
      if (classes.has(m[2]?.slice(0, -1))) continue;
      if (names.has(name)) bad.push(`${file}: ${name}`);
    }
  }
  expect(bad).toEqual([]);
});

/** The module entries of a package: the `.ts` files of the `exports` of its package.json. */
function entries(folder: string): string[] {
  const manifest: unknown = JSON.parse(readFileSync(path.join(ROOT, folder, "package.json"), "utf8"));
  const exported: unknown = typeof manifest === "object" && manifest != null ? Reflect.get(manifest, "exports") : {};
  // An entry with conditions (`aula-engine/cloud`) has a file for each.
  return Object.values(typeof exported === "object" && exported != null ? exported : {})
    .flatMap((value: unknown) => (typeof value === "object" && value != null ? Object.values(value) : [value]))
    .filter((file): file is string => typeof file === "string" && file.endsWith(".ts"))
    .map((file) => path.join(folder, file));
}

/** Whether `file` imports a WebAssembly module. A Worker bundler compiles those imports to
 * `WebAssembly.Module` values; Node's require cannot load them, so the top-level-await probe
 * skips such entries. The Worker build checks that its compiled modules load. */
function importsWasm(file: string): boolean {
  return /^\s*import\s+.*\s+from\s+["'][^"']*\.wasm["']/m.test(readFileSync(path.join(ROOT, file), "utf8"));
}

// One Node process requires each entry file: its module graph must not await at the top level.
test("an import of a core package does no async work: no top-level await", { timeout: 60_000 }, () => {
  // A module worker adds its `message` listener when its imports are done. A top-level await
  // under them (the engine's WebAssembly, #384) holds the worker, and the worker loses the
  // first request. Node's require() of an ES module fails on a top-level await anywhere in its
  // module graph (ERR_REQUIRE_ASYNC_MODULE). The engine and any other wasm load on their first
  // use instead.
  const core = Object.keys(LAYERS).filter((folder) => LAYERS[folder] === "core");
  const files = core.flatMap(entries).filter((file) => !importsWasm(file));
  expect(files).toContain("packages/aula/src/index.ts");
  expect(files).toContain("packages/aula/src/node.ts");
  expect(files).toContain("packages/aula-voice/src/index.ts");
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
