// The narrators that the page can offer, in the order of preference of each build. The narrator
// setting (choice.ts) lists the ones that this browser and this build can run, and the first of
// them is the default.
//
// To add a narrator, add one entry to `NARRATORS` and put its key in the order of each build
// (`ORDER`): the setting shows it with no other change.

import { kokoroId, TINY_VOCA_VOICES, tinyVocaId } from "@beff/aula-narration";

import { hasWebGPU } from "./gpu.ts";
import { narratorWorker } from "./start.ts";

/** What a narrator option can use: the parts of the browser that the entry gives, and the build. */
interface NarratorEnv {
  /** True in the build of `aula web`: its server has the narration API (`POST /speak`). */
  server: boolean;
  Worker: new (url: URL, options: WorkerOptions) => Worker;
  navigator: Navigator;
}

/** How the build worker reaches a narrator: the narration API of the page's server (http.ts), or
 * the port to a narrator worker that the page started (start.ts, port.ts). */
type NarratorLink = { kind: "server" } | { kind: "worker"; port: MessagePort };

/** A narrator that the page made, for the build worker: the identity of its voice
 * (`Narrator.id`) and its link. */
export interface MadeNarrator {
  id: string;
  link: NarratorLink;
}

/** One narrator that the setting can offer, in the browser `Env`. */
export interface NarratorOption<Env = NarratorEnv> {
  /** The name that the page keeps for the choice. Do not change it: a kept choice names it. */
  key: string;
  /** Its name in the setting. */
  label: string;
  /** What it needs before its first speech: the download, or where it runs. */
  size: string;
  /** Null when this browser and this build can run it; else what it needs, after its label
   * ("needs WebGPU (Chrome or Edge)"). */
  available(env: Env): Promise<string | null>;
  /** The narrator, for the build worker. The page makes it when it opens (the chosen narrator)
   * or when the person chooses it the first time, and keeps it. A narrator in the browser starts
   * its worker when it is made, and the worker loads its model. */
  make(env: Env): MadeNarrator;
}

/** The narrators, by key. */
const NARRATORS: Readonly<Record<string, NarratorOption>> = Object.fromEntries(
  [
    {
      key: "kokoro-server",
      label: "Kokoro on this computer",
      size: "aula web speaks with MLX or the CPU. No download in the browser.",
      available: (env: NarratorEnv) => Promise.resolve(env.server ? null : "needs aula web"),
      make: (): MadeNarrator => ({ id: kokoroId("server"), link: { kind: "server" } }),
    },
    {
      key: "kokoro-webgpu",
      label: "Kokoro in this browser",
      size: "WebGPU. Downloads 330 MB one time.",
      available: async (env: NarratorEnv) =>
        (await hasWebGPU(env.navigator)) ? null : "needs WebGPU (Chrome or Edge)",
      make: ({ Worker }: NarratorEnv): MadeNarrator => ({
        id: kokoroId("webgpu"),
        link: {
          kind: "worker",
          port: narratorWorker(() => new Worker(new URL("./worker.ts", import.meta.url), { type: "module" })),
        },
      }),
    },
    // tiny-voca runs on WebAssembly, in every browser.
    ...TINY_VOCA_VOICES.map((voice): NarratorOption => ({
      key: `tiny-voca-${voice.toLowerCase()}`,
      label: `tiny-voca ${voice === "F2" ? "(female)" : "(male)"} in this browser`,
      size: "American English, smaller and faster than Kokoro. Downloads 39 MB one time.",
      available: () => Promise.resolve(null),
      make: ({ Worker }) => ({
        id: tinyVocaId(voice, "wasm"),
        link: {
          kind: "worker",
          port: narratorWorker(
            () => new Worker(new URL("./tiny-voca-worker.ts", import.meta.url), { type: "module", name: voice }),
          ),
        },
      }),
    })),
  ].map((option) => [option.key, option]),
);

/** The keys of the narrators of each build, best first. `aula web` speaks with Kokoro on its
 * server (MLX or the CPU) by default. The Pages build speaks with tiny-voca by default: it runs in
 * every browser, with a small download. Its male voice comes first: its model card says that the
 * female voice sounds younger than intended. */
const ORDER = {
  server: ["kokoro-server", "kokoro-webgpu", "tiny-voca-m2", "tiny-voca-f2"],
  pages: ["tiny-voca-m2", "tiny-voca-f2", "kokoro-webgpu"],
} as const;

/** The narrators of the build, best first: `server` is true in the build of `aula web`. */
export function narratorsOf(server: boolean): readonly NarratorOption[] {
  return ORDER[server ? "server" : "pages"].flatMap((key) => NARRATORS[key] ?? []);
}
