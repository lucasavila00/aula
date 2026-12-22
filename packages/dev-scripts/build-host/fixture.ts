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
import { CUE, VOICE, WEIGHTS } from "./cue.ts";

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
  external: ["phonon-tts/*"],
});

const bag = voiceBag(sharedStorage);
const wasm = [...Object.values(CORE), new URL("../../aula-cli/src/generated/aula-render.core.wasm", import.meta.url)];
for (const url of [...wasm, ...Object.values(G2P_DATA)]) {
  const file = fileURLToPath(url);
  await copyFile(file, path.join(out, "files", path.basename(file)));
}
const file = catalogVoice(await getCatalogMemoized(bag), VOICE).files[0] ?? fault(`${VOICE} has no weight file`);
const weights = await bag.assets.hosted(file);
if (weights._tag === "Left") throw new Error(weights.left);
await writeFile(path.join(out, "files", WEIGHTS), weights.right);

const speech = await voiceNarrator(bag, VOICE, "en").speak(CUE.plain, CUE);
await writeFile(path.join(out, "node", "speech.f32"), new Uint8Array(speech.samples.buffer));
await writeFile(path.join(out, "node", "words.u32"), new Uint8Array((speech.words ?? fault("no word times")).buffer));

const cli = spawnSync(
  process.execPath,
  [at("../../aula-cli/src/cli.ts"), "preview", path.join(out, "node"), "thumbnail", "--video", "first-video"],
  { cwd: at("../../../fixtures"), stdio: ["ignore", "ignore", "inherit"] },
);
if (cli.status !== 0) throw new Error(`aula preview: exit ${String(cli.status)}`);
