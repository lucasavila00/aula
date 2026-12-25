// `node speech-fixture.ts <out>`: what the test of the voice in the build host (crates/aula-build)
// compares. It writes:
// - `modules/`: speech.ts and all that it imports, bundled, in files that import each other;
// - `files/`: the files that it reads, and `isolate/`: the empty folder of its output;
// - `node/`: the speech of the narrator of the CLI, made in Node.
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "esbuild-wasm";

import { fault, getEngineMemoized } from "aula-engine";
import { CORE } from "aula-engine/core-files";
import { liveNarrator } from "aula-voice";

import { sharedStorage, voiceBag } from "../assets.ts";
import { SENTENCE } from "./cue.ts";

const out = path.resolve(process.argv[2] ?? fault("give the output folder"));
const at = (file: string): string => fileURLToPath(new URL(file, import.meta.url));
for (const folder of ["modules", "files", "isolate", "node"]) await mkdir(path.join(out, folder), { recursive: true });

await build({
  entryPoints: [at("speech.ts")],
  bundle: true,
  format: "esm",
  platform: "browser",
  splitting: true,
  outdir: path.join(out, "modules"),
});

const bag = voiceBag(sharedStorage);
for (const url of Object.values(CORE)) {
  const file = fileURLToPath(url);
  await copyFile(file, path.join(out, "files", path.basename(file)));
}
const { catalog, site } = await getEngineMemoized(bag);
for (const file of [
  ...catalog.textModels.filter((one) => one.language === "en").flatMap((one) => one.files),
  ...site.voiceFiles("en"),
]) {
  const bytes = await bag.assets.hosted(file);
  if (bytes._tag === "Left") throw new Error(bytes.left);
  await writeFile(path.join(out, "files", file.sha256), bytes.right);
}
const speech = await liveNarrator(bag, "en").speak(SENTENCE);
await writeFile(path.join(out, "node", "speech.f32"), new Uint8Array(speech.samples.buffer));
await writeFile(path.join(out, "node", "speech.u32"), new Uint8Array(speech.words.buffer));
