// The code that a test of the build host (crates/aula-build) runs in V8: the speech of one sentence with
// the live voice of English. speech-fixture.ts bundles it and writes the files that it reads: the WebAssembly modules
// and the data files by their name, and the files of the voice by their SHA-256.

import { videoRun } from "@beff/aula";
import { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  fault,
  type FileUrl,
  importTex,
  memoryStorage,
  type RunStorageCapability,
  type TexCapability,
} from "aula-engine";
import { liveNarrator } from "aula-voice";

import { SENTENCE } from "./cue.ts";

/** The part of the WebAssembly API that this file uses. */
declare const WebAssembly: { compile(bytes: Uint8Array): Promise<object> };

const nameOf = (url: FileUrl): string => url.href.slice(url.href.lastIndexOf("/") + 1);

/** The files of the host that this file uses. */
interface Host {
  fs: { readFile(path: string): Uint8Array; writeFile(path: string, bytes: Uint8Array): void };
}

/** Reads the files in the folder `from`. Writes `speech.f32` (the samples) and
 * `speech.u32` (the sample of each word) into the folder `to`. */
export async function run([from, to]: readonly string[], { fs }: Host): Promise<number> {
  if (from == null || to == null) return fault("give two folders");
  const read = (name: string): Uint8Array => fs.readFile(`${from}/${name}`);
  await using runStorage = memoryStorage();
  const capabilities = Capabilities.create<AssetsCapability | RunStorageCapability | TexCapability>({
    runStorage,
    assets: {
      wasm: async (url) => WebAssembly.compile(read(nameOf(url))),
      hosted: async (file) => ({ _tag: "Right", right: read(file.sha256) }),
    },
    tex: importTex,
  });
  await using _run = await videoRun(capabilities);

  const speech = await liveNarrator(capabilities, "en").speak(SENTENCE);
  fs.writeFile(`${to}/speech.f32`, new Uint8Array(speech.samples.buffer));
  fs.writeFile(`${to}/speech.u32`, new Uint8Array(speech.words.buffer));
  return 0;
}
