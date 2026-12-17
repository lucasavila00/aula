// The page of the harness of tests/pool.spec.ts: the browser transport of the worker pool
// (aula-player's pool-browser.ts) in a page, as `window.poolHarness`. The test calls it with
// `page.evaluate`.

import { PACKAGED_FILES, WASM_FILES } from "aula-engine/capability";
import { hostedFileName, packagedName, wasmName } from "../../aula-player/src/pool/voice-files.ts";
import { browserPool } from "../../aula-player/src/pool/pool-browser.ts";
import { compileWasm, PHONON_WASM } from "../../aula-player/src/pool/phonon-wasm.ts";
import type { TaskRef } from "aula-project";
import type { Cue } from "aula-voice/cue-task";
import { AULA_VOICE_WEIGHTS } from "aula-voice";

/** The hex SHA-256 of `bytes`. */
async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A speech, with the hash of its samples. */
async function hash(speech: { samples: Float32Array<ArrayBuffer>; sampleRate: number; words: unknown }) {
  const bytes = new Uint8Array(speech.samples.buffer, speech.samples.byteOffset, speech.samples.byteLength);
  return {
    sha256: await sha256(bytes),
    count: speech.samples.length,
    sampleRate: speech.sampleRate,
    words: speech.words,
  };
}

const NESTED: TaskRef<undefined, string> = { module: "tasks", name: "nested" };
/** The tasks whose worker dies. */
const DIE = {
  die: { module: "tasks", name: "die" },
  dieWithCause: { module: "tasks", name: "dieWithCause" },
} satisfies Record<string, TaskRef<undefined, never>>;
const SIGNAL: TaskRef<number, { samples: Float32Array }> = { module: "tasks", name: "signal" };

/** The WebAssembly file of each build of Phonon, by its shared name (serve.ts serves them). */
const PHONON_FILES = {
  [PHONON_WASM.one]: "phonon/wasm/phonon_tts_simd_bg.wasm",
  [PHONON_WASM.threads]: "phonon/wasm-threads/phonon_tts_simd_bg.wasm",
};

/** A pool of `size` workers of `url`, and the workers that it started, the crashes, and the
 * compiles of each build of Phonon by the page. */
function pool(url: string, size: number, weights: string | null | undefined, files: Record<string, string>) {
  const started: Worker[] = [];
  const crashes: string[] = [];
  const compiles: Record<string, number> = {};
  const made = browserPool({
    worker: () => {
      const worker = new Worker(url, { type: "module", name: "aula-pool" });
      started.push(worker);
      return worker;
    },
    size,
    shared: {
      ...Object.fromEntries(
        WASM_FILES.map((file) => [wasmName(file), () => compileWasm(file.href, (given) => fetch(given))]),
      ),
      ...Object.fromEntries(
        PACKAGED_FILES.map((file) => [
          packagedName(file),
          async () => {
            const response = await fetch(file.href);
            if (!response.ok) throw new Error(`${file.href}: HTTP ${String(response.status)}`);
            return response.arrayBuffer();
          },
        ]),
      ),
      // aula-voice's English weight file, by its shared name.
      [hostedFileName(AULA_VOICE_WEIGHTS)]: async () => {
        if (weights == null) throw new Error("no weight file in this test");
        const response = await fetch(weights);
        return response.arrayBuffer();
      },
      // Each build of Phonon's runtime, compiled by the page, as the player's page does.
      ...Object.fromEntries(
        Object.entries(PHONON_FILES).map(([name, at]) => [
          name,
          () => {
            compiles[name] = (compiles[name] ?? 0) + 1;
            return compileWasm(at, (given) => fetch(given));
          },
        ]),
      ),
      // The files of a Phonon voice, by their shared name (aula-player's `hostedFileName`).
      ...Object.fromEntries(
        Object.entries(files).map(([name, at]) => [name, async () => (await fetch(at)).arrayBuffer()]),
      ),
    },
    crashed: (crash) => crashes.push(crash.message),
    log: () => undefined,
  });
  return { pool: made, started, crashes, compiles };
}

const harness = {
  /** The speech of `words` by the cue task of the player's pool (the worker at `url`): the hash of
   * its samples, their count, the rate and the word times. */
  async cue(url: string, weights: string, words: string[]) {
    await using made = pool(url, 1, weights, {}).pool;
    const task: TaskRef<Cue, { samples: Float32Array<ArrayBuffer>; sampleRate: number; words: unknown }> = {
      module: "cue",
      name: "speak",
    };
    // The same cue as the Node side of the test: one sentence.
    const text = { plain: words, sentences: [0], sentencePause: 1 };
    const speech = await made.run(task, { words, voice: "aula/aula", language: "en", text }, {});
    const bytes = new Uint8Array(speech.samples.buffer, speech.samples.byteOffset, speech.samples.byteLength);
    return {
      sha256: await sha256(bytes),
      count: speech.samples.length,
      sampleRate: speech.sampleRate,
      words: speech.words,
    };
  },
  /** The speech of one sentence of a Phonon voice, by the cue task of the player's pool with the
   * one-thread build (`cue`, on two workers at the same time) and with the thread build
   * (`cue-threads`, on its own worker). Each worker has its affinity, as the Phonon workers of the
   * player's page have. `files` gives the URL of each file of the voice by its
   * shared name. With it: the workers that started, and the compiles of each build by the page. */
  async phonon(url: string, weights: string, files: Record<string, string>, voice: Cue["voice"], words: string[]) {
    const { pool: workers, started, compiles } = pool(url, 1, weights, files);
    await using made = workers;
    type Run = TaskRef<Cue, { samples: Float32Array<ArrayBuffer>; sampleRate: number; words: unknown }>;
    const cue: Cue = { words, voice, language: "en", text: { plain: words, sentences: [0], sentencePause: 1 } };
    const one: Run = { module: "cue", name: "speak" };
    const threads: Run = { module: "cue-threads", name: "speak" };
    const [single, second] = await Promise.all(
      ["phonon-1", "phonon-2"].map(async (affinity) => hash(await made.run(one, cue, { affinity }))),
    );
    const threaded = await hash(await made.run(threads, cue, { affinity: "phonon-threads" }));
    return { single, second, threaded, isolated: crossOriginIsolated, workers: started.length, compiles };
  },
  /** The answer of a task that puts a task on the pool. */
  async nested(url: string) {
    await using made = pool(url, 1, undefined, {}).pool;
    return await made.run(NESTED, undefined, {});
  },
  /** A task whose worker dies (`task`), then a task: the error of the first, the result of the
   * second, the workers that started and the crashes. */
  async dies(url: string, task: keyof typeof DIE) {
    const { pool: workers, started, crashes } = pool(url, 1, undefined, {});
    await using made = workers;
    const died = await made.run(DIE[task], undefined, {}).then(
      () => "no error",
      (error: unknown) => (error instanceof Error ? error.message : String(error)),
    );
    const next = await made.run(SIGNAL, 4, {});
    return { died, next: next.samples.length, workers: started.length, crashes };
  },
};

Reflect.set(window, "poolHarness", harness);
