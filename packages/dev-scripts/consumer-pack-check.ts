// Packs @beff/aula, @beff/aula-cli and @beff/aula-method (or reuses AULA_TGZ / CLI_TGZ /
// METHOD_TGZ), installs them in a temp project, and checks:
// - the packed @beff/aula (package.json, JS and .d.ts) has no `@beff/aula-core`
// - `tsc` passes on a chapter that uses the authoring API
// - `await loadEngine()` then `m.Rectangle(...)` works from the packed package
// - `import("@beff/aula/vitest")` then `m.Rectangle(...)` works (same engine singleton)
// - `phonemize` of the packed `@beff/aula`, with no setup, gives the phonemes of the repository's
//   engine, with and without a project lexicon
// - `npx aula check --json` on that chapter gives findings, also with an older @beff/aula version
// It checks no list of export names: the package can add or remove exports on v0.
// types-pack-check.ts checks that the types of the tarball match its JS.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { phonemize } from "@beff/aula-core";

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
if (process.env.AULA_TGZ === undefined || process.env.CLI_TGZ === undefined) {
  run("pnpm", ["--filter", "@beff/aula", "build"], ROOT);
  run("pnpm", ["--filter", "aula-cli-src", "build"], ROOT);
  run("pnpm", ["pack", "--out", aulaTgz], join(ROOT, "packages/aula"));
  run("pnpm", ["pack", "--out", cliTgz], join(ROOT, "packages/aula-cli"));
}
if (process.env.METHOD_TGZ === undefined) {
  run("pnpm", ["--filter", "@beff/aula-method", "build"], ROOT);
  run("pnpm", ["pack", "--out", methodTgz], join(ROOT, "packages/aula-method"));
}

const extracted = join(temp, "packed");
mkdirSync(extracted);
execFileSync("tar", ["-xzf", aulaTgz, "-C", extracted]);
const packedRoot = join(extracted, "package");
const leak = spawnSync(
  "grep",
  ["-R", "-l", "--include=*.js", "--include=*.d.ts", "--include=*.json", "@beff/aula-core", packedRoot],
  { encoding: "utf8", maxBuffer: 2 * 1024 * 1024 },
);
if (leak.status === 0 && (leak.stdout ?? "").trim() !== "") {
  throw new Error(`packed files still name @beff/aula-core:\n${leak.stdout}`);
}
if (leak.status !== 0 && leak.status !== 1) {
  process.stderr.write((leak.stdout ?? "") + (leak.stderr ?? ""));
  throw new Error("grep failed while scanning the packed package");
}
const install = join(temp, "app");
mkdirSync(install);
writeFileSync(
  join(install, "package.json"),
  JSON.stringify(
    {
      private: true,
      type: "module",
      dependencies: {},
      scripts: { check: "aula check ." },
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
writeFileSync(
  join(install, "chapter.ts"),
  `import { AulaChapter, paragraph, say, show, m } from "@beff/aula";
export default AulaChapter({
id: "one",
heading: "One",
metaphor: "a test",
camera: "off",
rows: () => [
  paragraph(),
  say\`A square appears.\`,
  show\`a square\`\`25%\`((s) => {
    s.play(m.FadeIn(m.Square({ sideLength: 2 })));
  }),
],
});
`,
);
writeFileSync(
  join(install, "index.ts"),
  `import { AulaVideo } from "@beff/aula";
import chapter from "./chapter.ts";
export default AulaVideo({ id: "consumer", music: false, title: "Consumer", chapters: [chapter] });
`,
);

writeFileSync(
  join(install, "assert-load-engine.mjs"),
  `import { loadEngine, m } from "@beff/aula";
await loadEngine();
const box = m.Rectangle({ width: 1.0, height: 1.0 });
if (typeof box.width !== "number") {
console.error("m.Rectangle after loadEngine did not give a Mobject");
process.exit(1);
}
`,
);
writeFileSync(
  join(install, "assert-vitest-setup.mjs"),
  `import "@beff/aula/vitest";
import { m } from "@beff/aula";
const box = m.Rectangle({ width: 1.0, height: 1.0 });
if (typeof box.width !== "number") {
console.error("m.Rectangle after @beff/aula/vitest did not give a Mobject");
process.exit(1);
}
`,
);

// The readings that the packed package must give: the same as the engine of this repository.
const readings = [
  { text: "The narrator reads Kokoro.", lexicon: {} },
  { text: "aula", lexicon: { aula: { aula: { say: "ow la" } } } },
];
const wantReadings = await Promise.all(readings.map(async (r) => phonemize(r.text, r.lexicon)));
if (wantReadings.some((p) => p.trim() === "")) throw new Error(`the repository's phonemize gave empty phonemes`);
writeFileSync(
  join(install, "assert-phonemize.mjs"),
  `import { phonemize } from "@beff/aula";
const readings = ${JSON.stringify(readings)};
const want = ${JSON.stringify(wantReadings)};
for (const [i, r] of readings.entries()) {
const got = await phonemize(r.text, r.lexicon);
if (typeof got !== "string" || got.trim() === "" || got !== want[i]) {
  console.error("phonemize", JSON.stringify(r), "gave", JSON.stringify(got), "want", JSON.stringify(want[i]));
  process.exit(1);
}
}
`,
);
writeFileSync(
  join(install, "reading.ts"),
  `import { phonemize, type Lexicon } from "@beff/aula";
const lexicon: Lexicon = { aula: { aula: { say: "ow la" } }, phonon: { aula: { say: "ow la" } } };
export const reading: Promise<string> = phonemize("aula", lexicon);
`,
);

run("npm", ["install", aulaTgz, cliTgz, methodTgz, "typescript@5.9.3"], install);
run("npx", ["tsc", "-p", "."], install);
run("node", ["assert-load-engine.mjs"], install);
run("node", ["assert-vitest-setup.mjs"], install);
run("node", ["assert-phonemize.mjs"], install);

const check = spawnSync("npx", ["aula", "check", ".", "--json"], {
  cwd: install,
  encoding: "utf8",
  env: process.env,
});
if (check.status !== 0 && (check.stdout ?? "") === "") {
  process.stderr.write((check.stdout ?? "") + (check.stderr ?? ""));
  throw new Error("aula check --json failed with no stdout");
}
const parsed: unknown = JSON.parse(check.stdout ?? "");
if (typeof parsed !== "object" || parsed === null) throw new Error("check --json is not an object");
if (!("findings" in parsed) && !("errors" in parsed) && !("warnings" in parsed)) {
  throw new Error("check --json missing findings/errors/warnings");
}

const installedRaw: unknown = JSON.parse(readFileSync(join(install, "node_modules/@beff/aula/package.json"), "utf8"));
if (typeof installedRaw !== "object" || installedRaw === null) throw new Error("installed package.json missing");
writeFileSync(
  join(install, "node_modules/@beff/aula/package.json"),
  JSON.stringify({ ...installedRaw, version: "0.0.0-old" }, null, 2) + "\n",
);
const skewed = spawnSync("npx", ["aula", "check", ".", "--json"], {
  cwd: install,
  encoding: "utf8",
  env: process.env,
});
if ((skewed.stdout ?? "") === "" && skewed.status !== 0) {
  process.stderr.write((skewed.stdout ?? "") + (skewed.stderr ?? ""));
  throw new Error("aula check --json failed under version skew");
}
JSON.parse(skewed.stdout ?? "");

console.log("consumer pack check ok");
