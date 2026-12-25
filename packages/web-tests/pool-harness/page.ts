// The page of the harness of tests/pool.spec.ts: the browser transport of the worker pool
// (aula-player's pool-browser.ts) in a page, as `window.poolHarness`. The test calls it with
// `page.evaluate`.

import { WASM_FILES } from "aula-engine/core-files";
import { wasmName } from "../../aula-player/src/pool/voice-files.ts";
import { browserPool } from "../../aula-player/src/pool/pool-browser.ts";
import { compileWasm } from "../../aula-player/src/pool/wasm.ts";
import type { TaskRef } from "aula-project";
import type { SpokenSentence } from "aula-voice/sentence-task";
import type { Sentence, SentenceSpeech } from "aula-engine";

/** The hex SHA-256 of `bytes`. */
async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A speech, with the hash of its samples. */
async function hash({ samples, words }: SentenceSpeech) {
  const bytes = new Uint8Array(samples.slice().buffer);
  return { sha256: await sha256(bytes), count: samples.length, words };
}

const NESTED: TaskRef<undefined, string> = { module: "tasks", name: "nested" };
/** The tasks whose worker dies. */
const DIE = {
  die: { module: "tasks", name: "die" },
  dieWithCause: { module: "tasks", name: "dieWithCause" },
} satisfies Record<string, TaskRef<undefined, never>>;
const SIGNAL: TaskRef<number, { samples: Float32Array }> = { module: "tasks", name: "signal" };

/** A pool of `size` workers of `url`, and the workers that it started, the crashes, and the
 * number of compiles of each WebAssembly file by the page. */
function pool(url: string, size: number, files: Record<string, string>) {
  const started: Worker[] = [];
  const crashes: string[] = [];
  const compiles: Record<string, number> = {};
  const made = browserPool({
    worker: () => {
      const worker = new Worker(url, { type: "module", name: "aula-pool" });
      started.push(worker);
      return worker;
    },
    script: url,
    size,
    shared: {
      ...Object.fromEntries(
        Object.entries(WASM_FILES).map(([name, file]) => [
          wasmName(name),
          () => {
            compiles[name] = (compiles[name] ?? 0) + 1;
            return compileWasm(file.href, (given) => fetch(given));
          },
        ]),
      ),
      // The hosted files (aula-voice's weight file, the files of the G2P), by their shared
      // name (aula-player's `hostedFileName`).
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
  /** The speech of one sentence of the live voice of English, by the speech task of the player's pool, on two
   * workers at the same time. `files` gives the URL of each hosted file by its shared name. With it: the workers
   * that started, and the compiles of each WebAssembly file by the page. */
  async speech(url: string, files: Record<string, string>, sentence: Sentence) {
    const { pool: workers, started, compiles } = pool(url, 2, files);
    await using made = workers;
    const speak: TaskRef<SpokenSentence, SentenceSpeech> = { module: "speech", name: "speak" };
    const spoken: SpokenSentence = { sentence, language: "en" };
    const speeches = await Promise.all([1, 2].map(async () => hash(await made.run(speak, spoken, {}))));
    return { speeches, workers: started.length, compiles };
  },
  /** The answer of a task that puts a task on the pool. */
  async nested(url: string) {
    await using made = pool(url, 1, {}).pool;
    return await made.run(NESTED, undefined, {});
  },
  /** A task whose worker dies (`task`), then a task: the error of the first, the result of the
   * second, the workers that started and the crashes. */
  async dies(url: string, task: keyof typeof DIE) {
    const { pool: workers, started, crashes } = pool(url, 1, {});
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
