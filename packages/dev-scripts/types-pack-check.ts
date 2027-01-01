// Checks the types of the tarballs of @beff/aula, @beff/aula-method and @beff/aula-voice (AULA_TGZ, METHOD_TGZ and VOICE_TGZ) as a user gets them
// (#1070). pack-check.sh makes them and runs it, in CI and before a publish.
// - `dist/index.d.ts` exports each name that `src/index.ts` exports, and documents each name (of the index and of
//   `m`) that `src/index.ts` documents. The build adds the other types of the modules.
// - No comment of a declaration of @beff/aula or @beff/aula-voice has an issue number or names a private package.
// - `tsc` makes the declarations of fixtures/kit-logo (a video, a kit that imports
//   `type FontFile`) and of example-kit, with `@beff/aula` and `@beff/aula-method` from the
//   tarballs, not the sources (the theme of the fixtures is from `@beff/aula-method`). A declaration
//   names the types of @beff/aula, so this fails when a kit uses a type that is not an export (#3535).
// - `tsc --noEmit` passes on a chapter with the `lib` of es2022, no `@types/node` and no
//   `skipLibCheck`: the types of @beff/aula bring `Disposable` themselves. In it, `new` of a
//   Mobject or of a scene is a type error.
// - `tsc --noEmit` passes on a page that speaks with @beff/aula-voice, with the types of the browser and no `skipLibCheck`.
// It needs no network: the tarballs are unpacked into a temporary node_modules.
import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempDisposableSync,
  readdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { findPackageJSON } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { FIXTURES } from "@beff/aula-cli/test/copied-fixture";
import { createScanner, SyntaxKind } from "typescript/ast";
import {
  API,
  ModuleKind,
  ModuleResolutionKind,
  type RawCompilerOptions,
  ScriptTarget,
  type Symbol,
  SymbolFlags,
} from "typescript/sync";

import { FOLDERS } from "./workspace-graph.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const AULA = dirname(realpathSync(findPackageJSON("@beff/aula", import.meta.url) ?? ""));
const KIT = dirname(realpathSync(findPackageJSON("example-kit", import.meta.url) ?? ""));
using tempFolder = mkdtempDisposableSync(join(tmpdir(), "aula-types-"));
const temp = tempFolder.path;

const tgz = process.env.AULA_TGZ;
const methodTgz = process.env.METHOD_TGZ;
const voiceTgz = process.env.VOICE_TGZ;
if (tgz == null || methodTgz == null || voiceTgz == null)
  throw new Error("set AULA_TGZ, METHOD_TGZ and VOICE_TGZ to their tarballs: pack-check.sh does it");

// A user project: the packed @beff/aula and @beff/aula-method in node_modules, and the example kits.
const app = join(temp, "app");
const modules = join(app, "node_modules");
mkdirSync(join(modules, "@beff"), { recursive: true });
execFileSync("tar", ["-xzf", tgz, "-C", temp]);
cpSync(join(temp, "package"), join(modules, "@beff/aula"), { recursive: true });
// The one dependency of @beff/aula, as npm installs it next to the package.
cpSync(realpathSync(join(AULA, "node_modules/@beff/diy")), join(modules, "@beff/diy"), { recursive: true });
const methodFolder = join(temp, "method");
mkdirSync(methodFolder, { recursive: true });
execFileSync("tar", ["-xzf", methodTgz, "-C", methodFolder]);
cpSync(join(methodFolder, "package"), join(modules, "@beff/aula-method"), { recursive: true });
const voiceFolder = join(temp, "voice");
mkdirSync(voiceFolder, { recursive: true });
execFileSync("tar", ["-xzf", voiceTgz, "-C", voiceFolder]);
cpSync(join(voiceFolder, "package"), join(modules, "@beff/aula-voice"), { recursive: true });
const noModules = (from: string): boolean => !from.includes("node_modules");
cpSync(join(FIXTURES, "kit-logo"), join(app, "fixtures/kit-logo"), { recursive: true, filter: noModules });
cpSync(join(FIXTURES, "shared"), join(app, "fixtures/shared"), { recursive: true, filter: noModules });
cpSync(join(FIXTURES, "theme.ts"), join(app, "fixtures/theme.ts"));
cpSync(join(KIT, "package.json"), join(app, "examples/package.json"));
cpSync(join(KIT, "example-kit"), join(app, "examples/example-kit"), { recursive: true, filter: noModules });
symlinkSync(join(app, "examples"), join(modules, "example-kit"));

const problems: string[] = [];
using compiler = new API();

/** The exported names of `file` as the compiler sees them, and which of its public names (those of the index, and
 * those of `m` as `m.<name>`) have documentation. */
function exportsOf(file: string, options: RawCompilerOptions): { names: Set<string>; documented: Set<string> } {
  using program = compiler.createProgram([file], { ...options, noEmit: true });
  const { checker } = program.getProject();
  const symbol = checker.getSymbolOfSourceFile(file);
  if (symbol == null) throw new Error(`${file} is not a module`);
  const resolve = (s: Symbol): Symbol => (s.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s);
  const exported = checker.getExportsOfModule(symbol);
  const documented = new Set<string>();
  const read = (names: readonly Symbol[], prefix: string): void => {
    for (const name of names) {
      const target = resolve(name);
      if (prefix === "" && name.name === "m") read(checker.getExportsOfModule(target), "m.");
      else if (target.getDocumentationComment(checker).trim() !== "") documented.add(prefix + name.name);
    }
  };
  read(exported, "");
  return { names: new Set(exported.map((name) => name.name)), documented };
}

const config = compiler.parseConfigFile(join(AULA, "tsconfig.json"));
if (config.errors.length > 0) throw new Error(`packages/aula/tsconfig.json: ${JSON.stringify(config.errors)}`);
const sourceTypes = exportsOf(join(AULA, "src/index.ts"), config.options);
const dtsTypes = exportsOf(join(modules, "@beff/aula/dist/index.d.ts"), {
  module: ModuleKind.NodeNext,
  moduleResolution: ModuleResolutionKind.NodeNext,
  target: ScriptTarget.ES2022,
  lib: ["lib.es2022.d.ts"],
  types: [],
});
const dts = dtsTypes.names;
for (const name of sourceTypes.documented) {
  if (!dtsTypes.documented.has(name)) problems.push(`dist/index.d.ts has no documentation of ${name}`);
}
for (const name of sourceTypes.names) {
  if (!dts.has(name)) problems.push(`dist/index.d.ts does not export ${name}`);
}
// The comments of the declarations are the hover texts of the user: no issue number (`#1409`) and
// no name of a private package of the workspace.
const privateNames = FOLDERS.filter((folder) => folder.startsWith("packages/"))
  .map((folder) => Object(JSON.parse(readFileSync(join(ROOT, folder, "package.json"), "utf8"))))
  .filter((p) => Reflect.get(p, "private") === true)
  .map((p) => String(Reflect.get(p, "name")));
const privateName = new RegExp(`(?<![\\w-])(${privateNames.join("|")})(?![\\w-])`);
const shipped = ["@beff/aula/dist", "@beff/aula-voice/dist"].flatMap((folder) =>
  readdirSync(join(modules, folder), { recursive: true, encoding: "utf8" }).map((file) => join(folder, file)),
);
for (const file of shipped) {
  if (!file.endsWith(".d.ts")) continue;
  const scanner = createScanner(false);
  scanner.setText(readFileSync(join(modules, file), "utf8"));
  for (let token = scanner.scan(); token !== SyntaxKind.EndOfFile; token = scanner.scan()) {
    if (token !== SyntaxKind.SingleLineCommentTrivia && token !== SyntaxKind.MultiLineCommentTrivia) continue;
    const comment = scanner.getTokenText();
    const issue = /#\d+\b/.exec(comment)?.[0];
    if (issue != null) problems.push(`${file} has an issue number in a comment: ${issue}`);
    const name = privateName.exec(comment)?.[0];
    if (name != null) problems.push(`${file} names the private package ${name} in a comment`);
  }
}

writeFileSync(
  join(app, "tsconfig.json"),
  JSON.stringify(
    {
      compilerOptions: {
        target: "es2024",
        module: "nodenext",
        moduleResolution: "nodenext",
        lib: ["es2024"],
        types: [],
        strict: true,
        exactOptionalPropertyTypes: true,
        verbatimModuleSyntax: true,
        allowImportingTsExtensions: true,
        declaration: true,
        emitDeclarationOnly: true,
        rootDir: ".",
        outDir: "declarations",
      },
      include: ["fixtures/**/*.ts", "examples/**/*.ts"],
    },
    null,
    2,
  ) + "\n",
);
writeFileSync(join(app, "package.json"), JSON.stringify({ private: true, type: "module" }) + "\n");
const tsc = spawnSync("pnpm", ["exec", "tsc", "-p", app], { cwd: ROOT, encoding: "utf8" });
if (tsc.status !== 0)
  problems.push(`tsc --declaration on fixtures/kit-logo and example-kit failed:\n${tsc.stdout}${tsc.stderr}`);

const oldest = join(app, "oldest");
mkdirSync(oldest);
writeFileSync(
  join(oldest, "chapter.ts"),
  `import { AulaChapter, m, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "oldest",
  heading: say\`Oldest\`,
  metaphor: "a square.",
  ambientMotion: "breathe",
  timeline: () => {
    const square = m.Square({ sideLength: 1 });
    return [paragraph(), say\`A square.\`, show\`a square\`\`25%\`((s) => s.play(m.FadeIn(square)))];
  },
});

// Only aula makes a Mobject or a scene: \`new\` fails when the code runs, so it is a type error, also with a
// Mobject in the place of the node of the engine.
// @ts-expect-error
new m.Mobject();
// @ts-expect-error
new m.NumberLineMobject();
// @ts-expect-error
new m.BraceMobject(m.Square(), 1);
// @ts-expect-error
new m.Scene();
`,
);
writeFileSync(
  join(oldest, "tsconfig.json"),
  JSON.stringify({
    compilerOptions: {
      target: "es2022",
      module: "nodenext",
      moduleResolution: "nodenext",
      lib: ["es2022"],
      types: [],
      strict: true,
      skipLibCheck: false,
      noEmit: true,
    },
    include: ["chapter.ts"],
  }) + "\n",
);
const old = spawnSync("pnpm", ["exec", "tsc", "-p", oldest], { cwd: ROOT, encoding: "utf8" });
if (old.status !== 0) problems.push(`tsc --noEmit with the lib of es2022 failed:\n${old.stdout}${old.stderr}`);

const page = join(app, "page");
mkdirSync(page);
writeFileSync(
  join(page, "page.ts"),
  `import { loadVoice, type SpeakOptions, type Voice, type VoiceOptions } from "@beff/aula-voice";

const options: VoiceOptions = { language: "en", lexicon: { nginx: { ipa: "ˈɛndʒɪn ˈɛks" } } };
const wind: SpeakOptions = { ipa: [{ word: 2, sounds: "ˈwaɪnd" }] };
export async function speak(text: string): Promise<AudioBuffer> {
  const voice: Voice = await loadVoice(options);
  await voice.speak(text, wind);
  voice.stop();
  const sound = await voice.audio([text, "Then it ends."]);
  voice.close();
  return sound;
}
// @ts-expect-error
void loadVoice({ language: "fr" });
`,
);
writeFileSync(
  join(page, "tsconfig.json"),
  JSON.stringify({
    compilerOptions: {
      target: "es2022",
      module: "nodenext",
      moduleResolution: "nodenext",
      lib: ["es2022", "dom"],
      types: [],
      strict: true,
      skipLibCheck: false,
      noEmit: true,
    },
    include: ["page.ts"],
  }) + "\n",
);
const web = spawnSync("pnpm", ["exec", "tsc", "-p", page], { cwd: ROOT, encoding: "utf8" });
if (web.status !== 0) problems.push(`tsc --noEmit on a page with @beff/aula-voice failed:\n${web.stdout}${web.stderr}`);

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(
  `types pack check ok: ${String(dts.size)} names, ${String(dtsTypes.documented.size)} documented public names`,
);
