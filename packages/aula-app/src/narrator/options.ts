// The narrators that the page can offer, in the order of preference. The narrator setting
// (choice.ts) lists the ones that this browser and this build can run, and the first of them is
// the default.
//
// To add a narrator, add one entry to `NARRATORS`: the setting shows it with no other change.

import type { Narrator } from "@beff/aula-narration";

import { hasWebGPU } from "./gpu.ts";
import { httpNarrator, type PostJson } from "./http.ts";
import { workerNarrator } from "./webgpu.ts";

/** What a narrator option can use: the parts of the browser that the entry gives, and the build. */
export interface NarratorEnv {
  /** True in the build of `aula web`: its server has the narration API (`POST /speak`). */
  server: boolean;
  fetch: PostJson;
  Worker: new (url: URL, options: WorkerOptions) => Worker;
  navigator: Navigator;
}

/** One narrator that the setting can offer, in the browser `Env`. */
export interface NarratorOption<Env = NarratorEnv> {
  /** The name that the page keeps for the choice. Do not change it: a kept choice names it. */
  key: string;
  /** Its name in the setting. */
  label: string;
  /** What it needs before its first speech: the download, or where it runs. */
  size: string;
  /** True when it is the reference narrator of `aula check` (Kokoro, ONNX on the CPU, pinned):
   * its pacing is the same as the pacing of `check`. */
  reference: boolean;
  /** Null when this browser and this build can run it; else what it needs, after its label
   * ("needs WebGPU (Chrome or Edge)"). */
  available(env: Env): Promise<string | null>;
  /** The narrator. The page makes it when the person chooses it the first time, and keeps it.
   * It loads its model on its first speech. */
  make(env: Env): Narrator;
}

/** The narrators, best first. */
export const NARRATORS: readonly NarratorOption[] = [
  {
    key: "kokoro-server",
    label: "Kokoro on this computer",
    size: "aula web speaks with MLX or the CPU. No download in the browser.",
    // The page cannot see the server's backend: MLX on Apple Silicon is not the reference.
    reference: false,
    available: (env) => Promise.resolve(env.server ? null : "needs aula web"),
    make: (env) => httpNarrator(env.fetch),
  },
  {
    key: "kokoro-webgpu",
    label: "Kokoro in this browser",
    size: "WebGPU. Downloads 330 MB one time.",
    reference: false,
    available: async (env) => ((await hasWebGPU(env.navigator)) ? null : "needs WebGPU (Chrome or Edge)"),
    make: ({ Worker }) => workerNarrator(() => new Worker(new URL("./worker.ts", import.meta.url), { type: "module" })),
  },
];
