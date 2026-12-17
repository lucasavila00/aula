// Packs @beff/aula, @beff/aula-cli and @beff/aula-method (or reuses AULA_TGZ / CLI_TGZ /
// METHOD_TGZ), installs them in a temp project, and checks:
// - the packed @beff/aula (package.json, JS and .d.ts) has no import of `aula-engine`, nor of
//   `mathjax-full`: it bundles the part of MathJax that it uses
// - each file of a `generated/` folder in the two tarballs is loaded by a shipped file, no source
//   map has the generated glue in `sourcesContent`, and no wasm file has a `name` section or a
//   path of the build machine (#1594, #1595)
// - each runtime dependency of the packed @beff/aula is imported by a file of its dist
// - the packed @beff/aula-method has @beff/aula as a peer dependency, not a dependency, so a
//   project has one engine (#1614)
// - no file of the two tarballs has the same bytes as a file of an installed dependency (#1602),
//   but a license notice (licenses/, third-party-licenses/): it belongs to its component
// - `tsc` passes on a chapter that uses the authoring API and imports a picture, and the import
//   of each extension that aula loads is an `Asset` (#1127)
// - a Vitest run with the config of docs/agents/kits.md (`aulaFiles()`) makes `m.Rectangle(...)`,
//   `m.MathTex("x^2")` and `m.Tex("hello")` from the packed package in a run that the test opens
//   (`videoRun(await nodeEngine())`), and `@beff/aula` exports no load function. MathJax loads at the first
//   formula: the test file with no formula does not load it
// - the plugin `aulaFiles()` of `@beff/aula/node` makes the module of an imported file: its
//   default export is an Asset (#1127)
// - `npx aula tokens --video consumer` reads a text with the lexicon of the video (a test of a
//   reading), and `npx aula tokens --language en` without it
// - `npx aula check --json` on that chapter gives findings, and the imported picture and the
//   formula have no error. Its stdout is one JSON object, and its stderr ends with the out-of-date
//   line of the cache file. With an older @beff/aula version, it stops with `version-mismatch`,
//   and the out-of-date line is still the last line
// It checks no list of export names: the package can add or remove exports on v0.
// types-pack-check.ts checks that the types of the tarball match its JS.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempDisposableSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { ASSET_EXTENSIONS } from "aula-engine";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
using tempFolder = mkdtempDisposableSync(join(tmpdir(), "aula-consumer-"));
const temp = tempFolder.path;

function run(cmd: string, args: string[], cwd: string): string {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", env: process.env });
  if (r.status !== 0) {
    process.stderr.write((r.stdout ?? "") + (r.stderr ?? ""));
    throw new Error(`${cmd} ${args.join(" ")} failed`);
  }
  return r.stdout ?? "";
}

const aulaTgz = process.env.AULA_TGZ ?? join(temp, "aula.tgz");
const cliTgz = process.env.CLI_TGZ ?? join(temp, "aula-cli.tgz");
const methodTgz = process.env.METHOD_TGZ ?? join(temp, "aula-method.tgz");
if (process.env.AULA_TGZ == null || process.env.CLI_TGZ == null) {
  run("pnpm", ["--filter", "@beff/aula", "build"], ROOT);
  run("pnpm", ["--filter", "@beff/aula-cli", "build"], ROOT);
  run("pnpm", ["pack", "--out", aulaTgz], join(ROOT, "packages/aula"));
  run("pnpm", ["pack", "--out", cliTgz], join(ROOT, "packages/aula-cli"));
}
if (process.env.METHOD_TGZ == null) {
  run("pnpm", ["--filter", "@beff/aula-method", "build"], ROOT);
  run("pnpm", ["pack", "--out", methodTgz], join(ROOT, "packages/aula-method"));
}

const extracted = join(temp, "packed");
mkdirSync(extracted);
execFileSync("tar", ["-xzf", aulaTgz, "-C", extracted]);
const packedRoot = join(extracted, "package");
/** Fails if a file of the packed package with one of `includes` names `module` in quotes. */
function noImportOf(module: string, includes: readonly string[]): void {
  const leak = spawnSync(
    "grep",
    ["-R", "-l", "-E", ...includes.map((i) => `--include=${i}`), `["']${module}(/[^"']*)?["']`, packedRoot],
    { encoding: "utf8", maxBuffer: 2 * 1024 * 1024 },
  );
  if (leak.status === 0 && (leak.stdout ?? "").trim() !== "") {
    throw new Error(`packed files still import ${module}:\n${leak.stdout}`);
  }
  if (leak.status !== 0 && leak.status !== 1) {
    process.stderr.write((leak.stdout ?? "") + (leak.stderr ?? ""));
    throw new Error("grep failed while scanning the packed package");
  }
}
noImportOf("aula-engine", ["*.js", "*.d.ts", "*.json"]);
noImportOf("mathjax-full", ["*.js", "*.d.ts"]);
// Each runtime dependency of the packed @beff/aula is imported by its dist: a dependency that no
// file imports only makes each install bigger (#1593).
const packedJson: unknown = JSON.parse(readFileSync(join(packedRoot, "package.json"), "utf8"));
const declared = typeof packedJson === "object" && packedJson != null ? Reflect.get(packedJson, "dependencies") : null;
const dist = readdirSync(join(packedRoot, "dist"), { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".js"))
  .map((file) => readFileSync(join(packedRoot, "dist", file), "utf8"));
for (const name of typeof declared === "object" && declared != null ? Object.keys(declared) : []) {
  const quoted = ['"', "'"].flatMap((q) => [`${q}${name}${q}`, `${q}${name}/`]);
  if (!dist.some((body) => quoted.some((specifier) => body.includes(specifier)))) {
    throw new Error(`@beff/aula declares the dependency ${name}, but no file of its dist imports it`);
  }
}
// The packed @beff/aula-method takes the project's @beff/aula: a dependency would install a second
// engine next to it (#1614).
const methodFolder = join(temp, "packed-method");
mkdirSync(methodFolder);
execFileSync("tar", ["-xzf", methodTgz, "-C", methodFolder]);
const methodJson: unknown = JSON.parse(readFileSync(join(methodFolder, "package/package.json"), "utf8"));
const methodField = (key: string): unknown =>
  typeof methodJson === "object" && methodJson != null ? Reflect.get(methodJson, key) : null;
const methodDeps = methodField("dependencies");
if (typeof methodDeps === "object" && methodDeps != null && Reflect.has(methodDeps, "@beff/aula")) {
  throw new Error("@beff/aula-method declares @beff/aula as a dependency: it must be a peer dependency");
}
const methodPeers = methodField("peerDependencies");
if (typeof methodPeers !== "object" || methodPeers == null || !Reflect.has(methodPeers, "@beff/aula")) {
  throw new Error("@beff/aula-method does not declare @beff/aula as a peer dependency");
}
/** The names of the custom sections of the core wasm module `bytes`. */
function customSections(bytes: Uint8Array): string[] {
  const names: string[] = [];
  const leb = (at: number): [number, number] => {
    let value = 0;
    let shift = 0;
    for (;;) {
      const byte = bytes[at++] ?? 0;
      value += (byte & 0x7f) * 2 ** shift;
      shift += 7;
      if ((byte & 0x80) === 0) return [value, at];
    }
  };
  let at = 8;
  while (at < bytes.length) {
    const id = bytes[at] ?? 0;
    const [size, body] = leb(at + 1);
    if (id === 0) {
      const [length, name] = leb(body);
      names.push(Buffer.from(bytes.subarray(name, name + length)).toString("utf8"));
    }
    at = body + size;
  }
  return names;
}

/** Checks what the package build ships in the tarball `tgz` (#1594, #1595). */
function checkShipped(tgz: string): void {
  const dir = join(temp, `shipped-${basename(tgz)}`);
  mkdirSync(dir);
  execFileSync("tar", ["-xzf", tgz, "-C", dir]);
  const files = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
  const texts = new Map(
    files.filter((file) => /\.(js|json|d\.ts)$/.test(file)).map((file) => [file, readFileSync(file, "utf8")]),
  );
  for (const file of files) {
    const path = relative(dir, file);
    if (/(^|\/)generated\//.test(path)) {
      // A declaration is loaded by the import of its .js; the other files by their URL or path.
      const loaded = basename(file).replace(/\.d\.ts$/, ".js");
      const name = loaded.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const pattern = new RegExp(`/${name}["'\`]`);
      const declaration = path.endsWith(".d.ts");
      const loaders = [...texts].filter(([other]) => other !== file && (declaration || !other.endsWith(".d.ts")));
      if (!loaders.some(([, body]) => pattern.test(body)))
        throw new Error(`${basename(tgz)}: no shipped file loads ${path}`);
    }
    if (path.endsWith(".map")) {
      const map: unknown = JSON.parse(readFileSync(file, "utf8"));
      const sources: unknown = typeof map === "object" && map != null ? Reflect.get(map, "sources") : null;
      const contents: unknown = typeof map === "object" && map != null ? Reflect.get(map, "sourcesContent") : null;
      if (Array.isArray(sources) && Array.isArray(contents)) {
        sources.forEach((source: unknown, i) => {
          if (/\/generated\//.test(String(source)) && contents[i] != null)
            throw new Error(`${basename(tgz)}: ${path} has the content of ${String(source)}`);
        });
      }
    }
    if (path.endsWith(".wasm")) {
      const bytes = readFileSync(file);
      if (customSections(bytes).includes("name")) throw new Error(`${basename(tgz)}: ${path} has a name section`);
      const text = bytes.toString("latin1");
      for (const machinePath of ["/home/", ".cargo/registry"]) {
        if (text.includes(machinePath)) throw new Error(`${basename(tgz)}: ${path} has the path ${machinePath}`);
      }
    }
  }
}
checkShipped(aulaTgz);
checkShipped(cliTgz);

const install = join(temp, "app");
mkdirSync(install);
writeFileSync(
  join(install, "package.json"),
  JSON.stringify(
    {
      private: true,
      type: "module",
      dependencies: {},
      scripts: { check: "aula check" },
    },
    null,
    2,
  ) + "\n",
);
writeFileSync(
  join(install, "tsconfig.json"),
  JSON.stringify(
    {
      compilerOptions: {
        target: "es2024",
        module: "nodenext",
        moduleResolution: "nodenext",
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        allowImportingTsExtensions: true,
      },
      include: ["*.ts"],
    },
    null,
    2,
  ) + "\n",
);
mkdirSync(join(install, "pictures"));
copyFileSync(join(ROOT, "fixtures/image-scene/pictures/photo.png"), join(install, "pictures/photo.png"));
writeFileSync(
  join(install, "chapter.ts"),
  `import { AulaChapter, paragraph, say, show, m } from "@beff/aula";
import photo from "./pictures/photo.png";
export default AulaChapter({
id: "one",
heading: say\`One\`,
metaphor: "a test",
camera: "off",
timeline: () => [
  paragraph(),
  say\`A square appears.\`,
  show\`a square\`\`25%\`((s) => {
    s.play(m.FadeIn(m.Square({ sideLength: 2 })));
  }),
  say\`A formula appears.\`,
  show\`a formula\`\`25%\`((s) => {
    s.play(m.Write(m.MathTex("x^2").shift([0, 2])));
  }),
  say\`A photo appears.\`,
  show\`a photo\`\`25%\`((s) => {
    s.play(m.FadeIn(m.Image(photo, { height: 2 })));
  }),
],
});
`,
);
writeFileSync(
  join(install, "index.ts"),
  `import { AulaThumbnail, AulaVideo, m, say } from "@beff/aula";
export default AulaVideo({
thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
id: "consumer",
music: false,
title: say\`Consumer\`,
theme: { narration: { lexicon: { aula: { say: "ow la" } } } },
chapters: [() => import("./chapter.ts")],
});
`,
);
writeFileSync(join(install, "aula.json"), JSON.stringify({ entry: "./index.ts", theme: "./theme.ts", language: "en" }));
writeFileSync(
  join(install, "theme.ts"),
  `const theme = { music: { track: "major-125" as const } };\nexport default theme;\n`,
);
// The types of the import of each extension: no module of the video imports this file, so the
// files need not be there.
writeFileSync(
  join(install, "file-types.ts"),
  [
    'import type { Asset } from "@beff/aula";',
    'import { aulaFiles } from "@beff/aula/node";',
    'export const plugin: { name: string; enforce?: "pre" | "post" } = aulaFiles();',
    ...ASSET_EXTENSIONS.map((extension, i) => `import file${String(i)} from "./missing/file.${extension}";`),
    `export const files: Asset[] = [${ASSET_EXTENSIONS.map((_, i) => `file${String(i)}`).join(", ")}];`,
    "",
  ].join("\n"),
);

// A kit's Vitest, as docs/agents/kits.md gives it: each test opens its run.
writeFileSync(
  join(install, "vitest.config.mjs"),
  `import { aulaFiles } from "@beff/aula/node";
import { defineConfig } from "vitest/config";
export default defineConfig({
plugins: [aulaFiles()],
test: { include: ["*.test.mjs"] },
});
`,
);
// The files of MathJax that this Node process has loaded: `require` loads it at the first formula.
const MATHJAX = `import { createRequire } from "node:module";
const mathjax = () => Object.keys(createRequire(import.meta.url).cache).filter((file) => file.endsWith("tex-mathjax.js"));
`;
writeFileSync(
  join(install, "kit.test.mjs"),
  `import { expect, test } from "vitest";
import * as aula from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";
${MATHJAX}
test("a shape and a formula, with no load call", async () => {
await using run = await aula.videoRun(await nodeEngine());
expect(Object.keys(aula).filter((name) => name.startsWith("load"))).toEqual([]);
const { m } = aula;
expect(m.Rectangle({ width: 1, height: 1 }).width).toBe(1);
expect(mathjax()).toEqual([]);
expect(m.MathTex("x^2").width).toBeGreaterThan(0);
expect(mathjax().length).toBe(1);
expect(m.Tex("hello").width).toBeGreaterThan(0);
expect(() => m.MathTex("\\\\frac{")).toThrow(/does not parse/);
});
`,
);
writeFileSync(
  join(install, "no-formula.test.mjs"),
  `import { expect, test } from "vitest";
import { m, videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";
${MATHJAX}
test("a test file with no formula does not load MathJax", async () => {
await using run = await videoRun(await nodeEngine());
expect(m.Rectangle({ width: 1, height: 1 }).width).toBe(1);
expect(mathjax()).toEqual([]);
});
`,
);
writeFileSync(
  join(install, "assert-vite-plugin.mjs"),
  `import { aulaFiles } from "@beff/aula/node";
const source = aulaFiles().load("/kit/brand/logo.svg");
const made = (await import("data:text/javascript," + encodeURIComponent(source))).default;
if (made.file !== "/kit/brand/logo.svg" || made[Symbol.for("aula.asset")] !== true) {
console.error("aulaFiles() did not make the Asset of the file");
process.exit(1);
}
`,
);

run("npm", ["install", aulaTgz, cliTgz, methodTgz, "typescript@5.9.3", "vitest@5.1.2"], install);
run("npx", ["tsc", "-p", "."], install);

/** The files under `folder`, as absolute paths. */
function filesOf(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
}
const sha256 = (file: string): string => createHash("sha256").update(readFileSync(file)).digest("hex");
/** No file of the installed package `name` has the same bytes as a file of a dependency that it
 * declares: the package reads such a file from the dependency (#1602). A license notice that aula
 * ships belongs to its component, so the same bytes in a dependency is a coincidence. */
function checkNoDependencyCopy(name: string): void {
  const folder = join(install, "node_modules", name);
  const manifest: unknown = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
  const dependencies: unknown =
    typeof manifest === "object" && manifest != null ? Reflect.get(manifest, "dependencies") : null;
  const dependencyFiles = new Map<string, string>();
  for (const dependency of Object.keys(typeof dependencies === "object" && dependencies != null ? dependencies : {})) {
    const root = join(install, "node_modules", dependency);
    for (const file of filesOf(root)) dependencyFiles.set(sha256(file), relative(install, file));
  }
  for (const file of filesOf(folder)) {
    if (/(^|\/)(third-party-)?licenses\//.test(relative(folder, file).split(sep).join("/"))) continue;
    const same = dependencyFiles.get(sha256(file));
    if (same != null) throw new Error(`${name}: ${relative(folder, file)} has the same bytes as ${same}`);
  }
}
checkNoDependencyCopy("@beff/aula");
checkNoDependencyCopy("@beff/aula-cli");
run("npx", ["vitest", "run"], install);
run("node", ["assert-vite-plugin.mjs"], install);

/** The phonemes of `text` from the packed `aula tokens`, with the arguments `args`. */
function tokensOf(args: string[], text: string): string {
  const r = spawnSync("npx", ["aula", "tokens", ...args], {
    cwd: install,
    encoding: "utf8",
    env: process.env,
    input: JSON.stringify({ text }) + "\n",
  });
  if (r.status !== 0) {
    process.stderr.write((r.stdout ?? "") + (r.stderr ?? ""));
    throw new Error(`aula tokens ${args.join(" ")} failed`);
  }
  const phonemes = [...(r.stdout ?? "").matchAll(/"phonemes":("(?:[^"\\]|\\.)*")/g)].map((match) => {
    const value: unknown = JSON.parse(match[1] ?? '""');
    return String(value);
  });
  if (phonemes.length === 0) throw new Error(`aula tokens gave no phonemes: ${r.stdout ?? ""}`);
  return phonemes.join(" ");
}
// A test of a reading: with --video, the lexicon of the video reads "aula" as "ow la".
const read = tokensOf(["--video", "consumer"], "aula");
if (read !== tokensOf(["--language", "en"], "ow la") || read === tokensOf(["--language", "en"], "aula"))
  throw new Error(
    `aula tokens --video consumer read "aula" as ${JSON.stringify(read)}, not with the lexicon of the video`,
  );

// The cache file of the install says that a newer aula is on npm, checked now: `check` asks
// nothing, and prints the out-of-date line as the last line of stderr (#1651).
mkdirSync(join(install, "node_modules/.cache/aula"), { recursive: true });
writeFileSync(
  join(install, "node_modules/.cache/aula/update.json"),
  JSON.stringify({ checked: Date.now(), latest: "999.0.0" }),
);
const check = spawnSync("npx", ["aula", "check", "--json"], {
  cwd: install,
  encoding: "utf8",
  env: process.env,
});
/** The text ends with the out-of-date line of the cache file. */
const endsOutOfDate = (text: string): boolean =>
  /^aula \S+ is out of date: 999\.0\.0 is the latest\./.test(text.trimEnd().split("\n").at(-1) ?? "");
if (!endsOutOfDate(check.stderr ?? "")) {
  process.stderr.write(check.stderr ?? "");
  throw new Error("aula check --json did not end stderr with the out-of-date line");
}
if (check.status !== 0 && (check.stdout ?? "") === "") {
  process.stderr.write((check.stdout ?? "") + (check.stderr ?? ""));
  throw new Error("aula check --json failed with no stdout");
}
const parsed: unknown = JSON.parse(check.stdout ?? "");
if (typeof parsed !== "object" || parsed == null) throw new Error("check --json is not an object");
if (!("findings" in parsed) && !("errors" in parsed) && !("warnings" in parsed)) {
  throw new Error("check --json missing findings/errors/warnings");
}
if (/"code":\s*"(asset|import)-/.test(check.stdout ?? "")) {
  throw new Error(`aula check found a problem of the imported picture:\n${check.stdout ?? ""}`);
}
// The packed CLI loads MathJax at the formula of the chapter.
if (/MathJax|MathTex/.test(check.stdout ?? "")) {
  throw new Error(`aula check found a problem of the formula:\n${check.stdout ?? ""}`);
}

const installedRaw: unknown = JSON.parse(readFileSync(join(install, "node_modules/@beff/aula/package.json"), "utf8"));
if (typeof installedRaw !== "object" || installedRaw == null) throw new Error("installed package.json missing");
writeFileSync(
  join(install, "node_modules/@beff/aula/package.json"),
  JSON.stringify({ ...installedRaw, version: "0.0.0-old" }, null, 2) + "\n",
);
// Another version of @beff/aula stops the command with version-mismatch (#1651). With --json, the
// error is the finding of the one JSON object on stdout; the out-of-date notice is still the last
// line of stderr.
const skewed = spawnSync("npx", ["aula", "check", "--json"], {
  cwd: install,
  encoding: "utf8",
  env: process.env,
});
const skewedOut = skewed.stdout ?? "";
const skewedErr = skewed.stderr ?? "";
if (
  skewed.status !== 1 ||
  !/"code":\s*"version-mismatch"/.test(skewedOut) ||
  !skewedOut.includes("@beff/aula 0.0.0-old") ||
  !/@beff\/aula-cli \d+\.\d+\.\d+/.test(skewedOut) ||
  !endsOutOfDate(skewedErr)
) {
  process.stderr.write(skewedOut + skewedErr);
  throw new Error("aula check --json did not stop with version-mismatch and the out-of-date line under version skew");
}

console.log("consumer pack check ok");
