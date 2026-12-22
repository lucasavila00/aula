// `node speech-fixture.ts <out>`: what the test of the voices in the build host (crates/aula-build)
// compares. It writes:
// - `modules/`: speech.ts and all that it imports, bundled, in files that import each other;
// - `files/`: the files that it reads, and `isolate/`: the empty folder of its output;
// - `node/`: the speech of the narrator of the CLI, made in Node.
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "esbuild-wasm";

import { catalogVoice, fault, getCatalogMemoized } from "aula-engine";
import { CORE, G2P_DATA } from "aula-engine/capability";
import { voiceNarrator } from "aula-voice";

import { sharedStorage, voiceBag } from "../assets.ts";
import { CUE, VOICES } from "./cue.ts";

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
const wasm = [
  ...Object.values(CORE),
  // The build with one thread.
  import.meta.resolve("phonon-tts/wasm/phonon_tts_simd_bg.wasm"),
];
for (const url of [...wasm, ...Object.values(G2P_DATA)]) {
  const file = fileURLToPath(url);
  await copyFile(file, path.join(out, "files", path.basename(file)));
}
const catalog = await getCatalogMemoized(bag);
for (const file of [
  ...catalog.textModels.filter((one) => one.language === "en").flatMap((one) => one.files),
  ...Object.values(VOICES).flatMap((voice) => catalogVoice(catalog, voice).files),
]) {
  const bytes = await bag.assets.hosted(file);
  if (bytes._tag === "Left") throw new Error(bytes.left);
  await writeFile(path.join(out, "files", file.sha256), bytes.right);
}
for (const [name, voice] of Object.entries(VOICES)) {
  const speech = await voiceNarrator(bag, voice, "en").speak(CUE.plain, CUE);
  const words = speech.words ?? fault("the speech has no word times");
  await writeFile(path.join(out, "node", `${name}.f32`), new Uint8Array(speech.samples.buffer));
  await writeFile(path.join(out, "node", `${name}.u32`), new Uint8Array(words.buffer));
}
