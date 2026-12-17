// The structural rules of the JS monorepo (docs/agents/development.md, "Packages"):
// - each workspace package has one layer: shell, core, userspace or tooling;
// - imports go down only. A package may import only the layers that `MAY_IMPORT` gives, from the
//   `@beff/*` and other workspace dependencies of its package.json and from the import lines of
//   its sources. A relative import that leaves its package counts as an import of the package
//   where it lands. Tooling may import any package, and no other package imports tooling;
// - only tooling reaches into another package by a relative path: the others import its entry;
// - an import of a package names an entry of its `exports` (`.`, `./node`, `./vitest`): no other subpath;
// - no source of a package other than `@beff/aula` imports `engine`, `tts` or `music` from
//   aula-engine: the entry gives the engine (`getEngine`);
// - no hand-written TypeScript type or interface mirrors a WIT type: the engine-facing types
//   come only from the jco output of crates/aula-engine/wit/engine.wit. A type that names a class
//   of its file is a wrapper, not a mirror;
// - an import of a core package does no async work: no top-level await in its module graph
//   (but `@beff/aula/vitest`, the setup module of a kit's Vitest).
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const WIT = path.join(ROOT, "crates/aula-engine/wit/engine.wit");

type Layer = "shell" | "core" | "userspace" | "tooling";

/** The layer of each workspace package, by its folder. A new package needs a row here and in
 * the Packages table of docs/agents/development.md. */
const LAYERS: Readonly<Record<string, Layer>> = {
  "packages/aula-cli": "shell",
  "packages/aula-player": "shell",
  "packages/aula-homepage": "shell",
  "packages/aula": "core",
  "packages/aula-engine": "core",
  "packages/aula-voice": "core",
  "packages/aula-music": "core",
  "packages/aula-video": "core",
  "packages/aula-site": "core",
  "packages/aula-project": "core",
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

/** The workspace package folders (pnpm-workspace.yaml: packages/*, examples/*, projects/*, fixtures). */
function workspaceFolders(): string[] {
  return execFileSync(
    "git",
    [
      "ls-files",
      "--",
      "packages/*/package.json",
      "examples/*/package.json",
      "projects/*/package.json",
      "fixtures/package.json",
    ],
    {
      cwd: ROOT,
      encoding: "utf8",
    },
  )
    .split("\n")
    .filter((f) => f !== "")
    .map((f) => path.dirname(f));
}

const FOLDERS = workspaceFolders();

/** The folder of each workspace package, by its name in package.json. */
const BY_NAME = new Map<string, string>(
  FOLDERS.map((folder) => {
    const manifest: unknown = JSON.parse(readFileSync(path.join(ROOT, folder, "package.json"), "utf8"));
    const name: unknown = typeof manifest === "object" && manifest != null ? Reflect.get(manifest, "name") : undefined;
    return [String(name), folder];
  }),
);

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
function sources(folder: string): string[] {
  return execFileSync("git", ["ls-files", "-z", "--", "*.ts", "*.tsx", "*.mts", "*.js", "*.mjs"], {
    cwd: path.join(ROOT, folder),
    encoding: "utf8",
  })
    .split("\0")
    .filter((f) => f !== "")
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
const OUTSIDE = "(no package)";

/** The workspace package folder that a specifier of `file` names, or null for an npm package,
 * a Node module or a file of the same package. */
function target(file: string, spec: string, own: string): string | null | undefined {
  if (spec.startsWith(".")) {
    const resolved = path.relative(ROOT, path.resolve(ROOT, path.dirname(file), spec));
    // The vitest.config.ts of a package folder takes the root's Vitest config (`testsIn`): tool
    // config, not code of the package.
    if (resolved === "vitest.config.ts") return null;
    const found = FOLDERS.filter((f) => resolved === f || resolved.startsWith(`${f}${path.sep}`)).toSorted(
      (a, b) => b.length - a.length,
    )[0];
    if (found == null) return OUTSIDE;
    return found === own ? null : found;
  }
  const parts = spec.split("/");
  const name = spec.startsWith("@") ? parts.slice(0, 2).join("/") : (parts[0] ?? "");
  const found = BY_NAME.get(name);
  return found == null || found === own ? null : found;
}

/** Each import of one workspace package by another: `from -> to (where)`. */
function edges(): { from: string; to: string; where: string }[] {
  const out: { from: string; to: string; where: string }[] = [];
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
  const bad = edges().flatMap(({ from, to, where }) => {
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
  const all = edges().map(({ from, to }) => `${from} -> ${to}`);
  expect(all).toContain("packages/aula-cli -> packages/aula-voice");
  expect(all).toContain("packages/aula-cli -> packages/aula-video");
  expect(all).toContain("packages/aula-player -> packages/aula-project");
  expect(all).toContain("fixtures -> examples/example-kit");
});

/** The spec of an import line of `where` (`<file>: <spec>`), or null for a package.json. */
function specOf(where: string): string | null | undefined {
  const at = where.indexOf(": ");
  return at < 0 ? null : where.slice(at + 2);
}

test("only tooling reaches into another package by a relative path", () => {
  const bad = edges().filter(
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

test("only the authoring API of @beff/aula holds the engine of a run: no other source imports engine, tts or music", () => {
  // Each other package gets the engine from its entry, as an argument or `getEngine`.
  const held = new Set(["engine", "tts", "music"]);
  const bad = FOLDERS.filter((folder) => folder.startsWith("packages/") && folder !== "packages/aula")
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
  const bad = edges().filter(({ to, where }) => {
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
  return Object.values(typeof exported === "object" && exported != null ? exported : {})
    .filter((file): file is string => typeof file === "string" && file.endsWith(".ts"))
    .map((file) => path.join(folder, file));
}

// It starts one Node process per entry file: more than the default 5 seconds on a CI runner.
test("an import of a core package does no async work: no top-level await", { timeout: 60_000 }, () => {
  // A module worker adds its `message` listener when its imports are done. A top-level await
  // under them (the engine's WebAssembly, #384) holds the worker, and the worker loses the
  // first request. Node's require() of an ES module fails on a top-level await anywhere in its
  // module graph (ERR_REQUIRE_ASYNC_MODULE). The engine and any other wasm load on their first
  // use instead.
  const core = Object.keys(LAYERS).filter((folder) => LAYERS[folder] === "core");
  // `@beff/aula/vitest` is the setup module of a kit's Vitest: its purpose is to await the load.
  const files = core.flatMap(entries).filter((file) => file !== "packages/aula/src/vitest.ts");
  expect(files).toContain("packages/aula/src/index.ts");
  expect(files).toContain("packages/aula/src/node.ts");
  expect(files).toContain("packages/aula-voice/src/index.ts");
  const bad = files.flatMap((file) => {
    const run = spawnSync(process.execPath, ["-e", "require(process.argv[1])", path.join(ROOT, file)], {
      cwd: ROOT,
      encoding: "utf8",
    });
    if (run.status === 0) return [];
    return [`${file}: ${run.stderr.split("\n").find((line) => line.includes("Error")) ?? run.stderr}`];
  });
  expect(bad).toEqual([]);
});
