// The page of the harness of tests/pool.spec.ts: the browser transport of the worker pool
// (aula-app's pool-browser.ts) in a page, as `window.poolHarness`. The test calls it with
// `page.evaluate`.

import { compileEngineModules, g2pData } from "../../aula-core/src/load.ts";
import { browserPool } from "../../aula-app/src/pool/pool-browser.ts";
import type { TaskRef } from "../../aula-project/src/pool.ts";

/** The hex SHA-256 of `bytes`. */
async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const NESTED: TaskRef<undefined, string> = { module: "tasks", name: "nested" };
const DIE: TaskRef<undefined, never> = { module: "tasks", name: "die" };
const SIGNAL: TaskRef<number, { samples: Float32Array }> = { module: "tasks", name: "signal" };

/** A pool of `size` workers of `url`, and the workers that it started, and the crashes. */
function pool(url: string, size: number, weights?: string) {
  const started: Worker[] = [];
  const crashes: string[] = [];
  const made = browserPool({
    worker: () => {
      const worker = new Worker(url, { type: "module", name: "aula-pool" });
      started.push(worker);
      return worker;
    },
    size,
    shared: {
      engine: compileEngineModules,
      g2p: () => g2pData(false),
      weights: async () => {
        if (weights === undefined) throw new Error("no weight file in this test");
        const response = await fetch(weights);
        return response.arrayBuffer();
      },
    },
    crashed: (message) => crashes.push(message),
    log: () => undefined,
  });
  return { pool: made, started, crashes };
}

const harness = {
  /** The speech of `words` by the cue task of the player's pool (the worker at `url`): the hash of
   * its samples, their count, the rate and the word times. */
  async cue(url: string, weights: string, words: string[]) {
    const { pool: made } = pool(url, 1, weights);
    const task: TaskRef<
      { words: string[] },
      { samples: Float32Array<ArrayBuffer>; sampleRate: number; words: unknown }
    > = { module: "cue", name: "speak" };
    const speech = await made.run(task, { words });
    await made.close();
    const bytes = new Uint8Array(speech.samples.buffer, speech.samples.byteOffset, speech.samples.byteLength);
    return {
      sha256: await sha256(bytes),
      count: speech.samples.length,
      sampleRate: speech.sampleRate,
      words: speech.words,
    };
  },
  /** The answer of a task that puts a task on the pool. */
  async nested(url: string) {
    const { pool: made } = pool(url, 1);
    const answer = await made.run(NESTED, undefined);
    await made.close();
    return answer;
  },
  /** A task whose worker dies, then a task: the error of the first, the result of the second,
   * the workers that started and the crashes. */
  async dies(url: string) {
    const { pool: made, started, crashes } = pool(url, 1);
    const died = await made.run(DIE, undefined).then(
      () => "no error",
      (error: unknown) => (error instanceof Error ? error.message : String(error)),
    );
    const next = await made.run(SIGNAL, 4);
    await made.close();
    return { died, next: next.samples.length, workers: started.length, crashes };
  },
};

Reflect.set(window, "poolHarness", harness);
