// The structural rules of the JS monorepo (docs/agents/development.md, "Packages"):
// - each workspace package has one layer: shell, core, userspace or tooling;
// - imports go down only. A package may import only the layers that `MAY_IMPORT` gives, from the
//   `@beff/*` and other workspace dependencies of its package.json and from the import lines of
//   its sources. A relative import that leaves its package counts as an import of the package
//   where it lands. Tooling may import any package, and no other package imports tooling;
// - no hand-written TypeScript type or interface mirrors a WIT type: the engine-facing types
//   come only from the jco output of crates/aula-engine/wit/engine.wit. A type that names a class
//   of its file is a wrapper, not a mirror;
// - an import of a core package does no async work: no top-level await in its module graph.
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
  "packages/aula-cli-src": "shell",
  "packages/aula-cli": "shell",
  "packages/aula-app": "shell",
  "packages/aula-web-pages": "shell",
  "packages/aula-homepage": "shell",
  "packages/aula": "core",
  "packages/aula-core": "core",
  "packages/aula-narration": "core",
  "packages/aula-bundle": "core",
  "packages/aula-video": "core",
  "packages/aula-method": "userspace",
  "examples/example-kit": "userspace",
  "projects/en": "userspace",
  "projects/pt-br": "userspace",
  "projects/es-419": "userspace",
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

/** The only imports from one shell into another: a build imports the app that it builds. The
 * CLI and the app run on different platforms and share code only through core packages. */
const SHELL_BUILDS: Readonly<Record<string, readonly string[]>> = {
  "packages/aula-web-pages": ["packages/aula-app"],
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
    const allowed =
      MAY_IMPORT[a].includes(b) || (a === "shell" && b === "shell" && (SHELL_BUILDS[from] ?? []).includes(to));
    return allowed ? [] : [`${where} (${a} imports ${b} ${to})`];
  });
  expect(bad).toEqual([]);
});

test("the check sees the imports of the packages", () => {
  // A guard against a check that passes because it reads nothing.
  const all = edges().map(({ from, to }) => `${from} -> ${to}`);
  expect(all).toContain("packages/aula-cli-src -> packages/aula-narration");
  expect(all).toContain("packages/aula-cli-src -> packages/aula-video");
  expect(all).toContain("packages/aula-web-pages -> packages/aula-app");
  expect(all).toContain("fixtures -> examples/example-kit");
});

function pascal(kebab: string): string {
  return kebab
    .split("-")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join("");
}

test("no hand-written type mirrors a WIT type", () => {
  const wit = readFileSync(WIT, "utf8");
  const names = new Set(
    [...wit.matchAll(/^\s*(?:record|variant|enum|flags|resource)\s+([a-z0-9-]+)/gm)].map((m) => pascal(m[1] ?? "")),
  );
  const bad: string[] = [];
  for (const file of sources("packages").filter((f) => f.endsWith(".ts"))) {
    const text = readFileSync(path.join(ROOT, file), "utf8");
    // A type that names a hand-written class of the same file (`type Mobject = MobjectClass;`) wraps
    // the engine handle; it does not mirror the WIT type.
    const classes = new Set([...text.matchAll(/^\s*(?:export\s+)?class\s+([A-Z][A-Za-z0-9]*)/gm)].map((c) => c[1]));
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
  // use instead. `@beff/aula/vitest` is the exception: Vitest setupFiles only, never a worker.
  const skip = new Set(["packages/aula/src/vitest.ts"]);
  const core = Object.keys(LAYERS).filter((folder) => LAYERS[folder] === "core");
  const files = core.flatMap(entries);
  expect(files).toContain("packages/aula/src/index.ts");
  expect(files).toContain("packages/aula/src/vitest.ts");
  expect(files).toContain("packages/aula-narration/src/index.ts");
  const bad = files
    .filter((file) => !skip.has(file))
    .flatMap((file) => {
      const run = spawnSync(process.execPath, ["-e", "require(process.argv[1])", path.join(ROOT, file)], {
        cwd: ROOT,
        encoding: "utf8",
      });
      if (run.status === 0) return [];
      return [`${file}: ${run.stderr.split("\n").find((line) => line.includes("Error")) ?? run.stderr}`];
    });
  expect(bad).toEqual([]);
});
