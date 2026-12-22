// The code that the tests of the build host (crates/aula-build) run in V8: the thumbnail of a video,
// and the speech of one cue with two voices. fixture.ts bundles it with the video and gives it its files: the
// WebAssembly modules and the data files by their name, and the files of the voices by their SHA-256.

import { type AulaVideo, renderThumbnail, resolveVideo, type ThemePart, videoRun } from "@beff/aula";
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

/** The files `thumbnail.png`, and for each voice `<name>.f32` (the samples) and `<name>.u32` (the sample
 * of each word). */
export async function make(
  source: AulaVideo,
  repositoryTheme: ThemePart,
  files: ReadonlyMap<string, Uint8Array>,
): Promise<Map<string, Uint8Array>> {
  const read = (name: string): Uint8Array => files.get(name) ?? fault(`the build has no file ${name}`);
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
    tex: { sync: () => fault("the video of this test has no formula") },
  });
  await using _run = await videoRun(capabilities);

  const video = resolveVideo(source, { repositoryTheme, language: "en", warningsAreErrors: false });
  const drawn = renderThumbnail(video, await video.thumbnail(), {});
  if (!drawn.ok || drawn.value == null) throw new Error(JSON.stringify(drawn.diagnostics));
  // The glue of the renderer gets its module with `fetch` when it is not in Node.
  Object.assign(globalThis, { fetch: async (url: URL) => WebAssembly.compile(read(nameOf(url))) });
  const { stillPng } = await import("../../aula-cli/src/still-png.ts");

  const made = new Map([["thumbnail.png", stillPng(new Uint8Array(drawn.value.scene))]]);
  for (const [name, voice] of Object.entries(VOICES)) {
    const speech = await voiceNarrator(capabilities, voice, "en").speak(CUE.plain, CUE);
    const words = speech.words ?? fault("the speech has no word times");
    made.set(`${name}.f32`, new Uint8Array(speech.samples.buffer));
    made.set(`${name}.u32`, new Uint8Array(words.buffer));
  }
  return made;
}
