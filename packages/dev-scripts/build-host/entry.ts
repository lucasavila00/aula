// The code that the tests of the build host (crates/aula-build) run in V8: the thumbnail of a video,
// and the speech of one cue. fixture.ts bundles it with the video and gives it its files: the
// WebAssembly modules, the data files and the weights of the voice, by the name of each file.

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

import { CUE, VOICE, WEIGHTS } from "./cue.ts";

/** The part of the WebAssembly API that this file uses. */
declare const WebAssembly: { compile(bytes: Uint8Array): Promise<object> };

const nameOf = (url: FileUrl): string => url.href.slice(url.href.lastIndexOf("/") + 1);

/** The files `thumbnail.png`, `speech.f32` (the samples) and `words.u32` (the sample of each word). */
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
      hosted: async () => ({ _tag: "Right", right: read(WEIGHTS) }),
    },
    phonon: () => fault("the voice of this test is not a Phonon voice"),
    tex: { sync: () => fault("the video of this test has no formula") },
  });
  await using _run = await videoRun(capabilities);

  const video = resolveVideo(source, { repositoryTheme, language: "en", warningsAreErrors: false });
  const drawn = renderThumbnail(video, await video.thumbnail(), {});
  if (!drawn.ok || drawn.value == null) throw new Error(JSON.stringify(drawn.diagnostics));
  // The glue of the renderer gets its module with `fetch` when it is not in Node.
  Object.assign(globalThis, { fetch: async (url: URL) => WebAssembly.compile(read(nameOf(url))) });
  const { stillPng } = await import("../../aula-cli/src/still-png.ts");

  const speech = await voiceNarrator(capabilities, VOICE, "en").speak(CUE.plain, CUE);
  const words = speech.words ?? fault("the speech has no word times");
  return new Map([
    ["thumbnail.png", stillPng(new Uint8Array(drawn.value.scene))],
    ["speech.f32", new Uint8Array(speech.samples.buffer)],
    ["words.u32", new Uint8Array(words.buffer)],
  ]);
}
