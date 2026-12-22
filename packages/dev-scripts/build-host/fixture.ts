// `node fixture.ts <out>`: what the tests of the build host (crates/aula-build) compare. It writes:
// - `modules/`: entry.ts and all that it imports, bundled, in files that import each other;
// - `files/`: the files that the entry reads;
// - `node/`: the same outputs, made in Node: the thumbnail of `aula preview`, and the speech of the
//   narrator of the CLI.
import { spawnSync } from "node:child_process";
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
for (const folder of ["modules", "files", "node"]) await mkdir(path.join(out, folder), { recursive: true });

await build({
  stdin: {
    contents: `
      import video from "../../../fixtures/first-video/index.ts";
      import theme from "../../../fixtures/theme.ts";
      import { make } from "./entry.ts";
      export const build = (files) => make(video, theme, files);
    `,
    resolveDir: at("."),
    sourcefile: "entry.js",
  },
  bundle: true,
  format: "esm",
  platform: "browser",
  splitting: true,
  outdir: path.join(out, "modules"),
  entryNames: "entry",
});

const bag = voiceBag(sharedStorage);
const wasm = [
  ...Object.values(CORE),
  new URL("../../aula-cli/src/generated/aula-render.core.wasm", import.meta.url),
  // The build of `requirePhonon`: one thread.
  import.meta.resolve("phonon-tts/wasm/phonon_tts_simd_bg.wasm"),
];
for (const url of [...wasm, ...Object.values(G2P_DATA)]) {
  const file = fileURLToPath(url);
  await copyFile(file, path.join(out, "files", path.basename(file)));
}
for (const [name, voice] of Object.entries(VOICES)) {
  for (const file of catalogVoice(await getCatalogMemoized(bag), voice).files) {
    const bytes = await bag.assets.hosted(file);
    if (bytes._tag === "Left") throw new Error(bytes.left);
    await writeFile(path.join(out, "files", file.sha256), bytes.right);
  }
  const speech = await voiceNarrator(bag, voice, "en").speak(CUE.plain, CUE);
  const words = speech.words ?? fault("the speech has no word times");
  await writeFile(path.join(out, "node", `${name}.f32`), new Uint8Array(speech.samples.buffer));
  await writeFile(path.join(out, "node", `${name}.u32`), new Uint8Array(words.buffer));
}

const cli = spawnSync(
  process.execPath,
  [at("../../aula-cli/src/cli.ts"), "preview", path.join(out, "node"), "thumbnail", "--video", "first-video"],
  { cwd: at("../../../fixtures"), stdio: ["ignore", "ignore", "inherit"] },
);
if (cli.status !== 0) throw new Error(`aula preview: exit ${String(cli.status)}`);
