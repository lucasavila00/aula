// The code that a test of the build host (crates/aula-build) runs in V8: the speech of one cue with
// two voices. speech-fixture.ts bundles it and writes the files that it reads: the WebAssembly modules
// and the data files by their name, and the files of the voices by their SHA-256.

import { videoRun } from "@beff/aula";
import { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  fault,
  type FileUrl,
  memoryStorage,
  type RunStorageCapability,
  type TexCapability,
} from "aula-engine";
import { type PhononCapability, voiceNarrator } from "aula-voice";

import { CUE, VOICES } from "./cue.ts";

/** The part of the WebAssembly API that this file uses. */
declare const WebAssembly: { compile(bytes: Uint8Array): Promise<object> };

const nameOf = (url: FileUrl): string => url.href.slice(url.href.lastIndexOf("/") + 1);

/** The files of the host that this file uses. */
interface Host {
  fs: { readFile(path: string): Uint8Array; writeFile(path: string, bytes: Uint8Array): void };
}

/** Reads the files in the folder `from`. For each voice, writes `<name>.f32` (the samples) and
 * `<name>.u32` (the sample of each word) into the folder `to`. */
export async function run([from, to]: readonly string[], { fs }: Host): Promise<number> {
  if (from == null || to == null) return fault("give two folders");
  const read = (name: string): Uint8Array => fs.readFile(`${from}/${name}`);
  await using runStorage = memoryStorage();
  const capabilities = Capabilities.create<AssetsCapability | PhononCapability | RunStorageCapability | TexCapability>({
    runStorage,
    assets: {
      packaged: async (url) => read(nameOf(url)),
      wasm: async (url) => WebAssembly.compile(read(nameOf(url))),
      hosted: async (file) => ({ _tag: "Right", right: read(file.sha256) }),
    },
    phonon: async () => {
      const runtime = await import("phonon-tts/raw");
      await runtime.default({ module_or_path: read("phonon_tts_simd_bg.wasm") });
      return runtime;
    },
    tex: { sync: () => fault("the cue of this test has no formula") },
  });
  await using _run = await videoRun(capabilities);

  for (const [name, voice] of Object.entries(VOICES)) {
    const speech = await voiceNarrator(capabilities, voice, "en").speak(CUE.plain, CUE);
    const words = speech.words ?? fault("the speech has no word times");
    fs.writeFile(`${to}/${name}.f32`, new Uint8Array(speech.samples.buffer));
    fs.writeFile(`${to}/${name}.u32`, new Uint8Array(words.buffer));
  }
  return 0;
}
