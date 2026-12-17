// `aula preview` of the fixture project under plain Node, with a narrator that says each word in
// 0.3 s and the renderer on a worker pool of one worker: prints `{ ok, written, maxRss }` as JSON (`maxRss` in
// bytes, the peak memory of this process). large-morph.test.ts runs it in a process of its own,
// so the peak is the peak of the preview.
//
// On Linux the peak is `VmHWM` of /proc/self/status: the peak of this program. `maxRSS` of
// `process.resourceUsage()` keeps the peak across `execve`, and Node starts this process with a
// fork of the test's worker, whose copy holds all the memory of that worker: with Vitest's
// `isolate: false`, also the memory of each test file that ran in it before.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";

import { Capabilities } from "@beff/diy";
import {
  Lazy,
  type LaziesCapability,
  type EngineCapability,
  type G2pCapability,
  type TaggerCapability,
} from "aula-engine";
import { nodeEngine } from "@beff/aula/node";
import type { PoolCapability } from "aula-project";

import type {
  ClockCapability,
  EnvCapability,
  FreeMemoryCapability,
  LogCapability,
  NarratorCapability,
  ThreadCapability,
  TimerCapability,
} from "../../../src/capabilities.ts";
import { stillClock } from "../clock.ts";
import { collectingLog } from "../capabilities.ts";
import { preview } from "../../../src/commands.ts";
import { nodePool, POOL_WORKER } from "../../../src/pool-node.ts";
import project from "./index.ts";
import { oneNarrator } from "aula-voice";
import { videoRun } from "@beff/aula";
import { nodeCapabilities } from "../../../src/node-capabilities.ts";
import { resolvedVideo } from "../../test-inputs.ts";

const out: string[] = [];
await using lazies = Lazy.scope();
// The engine of the test helpers (`resolvedVideo`): one engine for the whole run.
const entryBag = Capabilities.create<LaziesCapability | LogCapability>({ lazies, log: collectingLog(out, out) });
const node = Capabilities.extend(
  Capabilities.extend(entryBag, nodeCapabilities(entryBag)),
  Capabilities.create<EngineCapability | G2pCapability | TaggerCapability>(nodeEngine()),
);
await using run = await videoRun(node);
const ROOT = fileURLToPath(new URL("../../../../..", import.meta.url));
const [work = ""] = process.argv.slice(2);
/** The timing of `words`: 0.3 s for each word, at 24 kHz. */
const timing = (words: readonly string[]) => ({
  samples: words.length * 7200,
  sampleRate: 24_000,
  sentences: null,
  words: words.map((_, i) => i * 7200),
});
const base = Capabilities.extend(
  node,
  Capabilities.create<ClockCapability | EnvCapability | FreeMemoryCapability | ThreadCapability | TimerCapability>({
    clock: stillClock,
    env: { variables: process.env, temp: work, parallelism: 1 },
    thread: (entry, options) => new Worker(entry, options),
    freeMemory: () => Number.POSITIVE_INFINITY,
    timer: () => ({ [Symbol.dispose]: () => undefined }),
  }),
);
await using pool = nodePool(base, 1, POOL_WORKER, undefined);
const capabilities = Capabilities.extend(
  base,
  Capabilities.create<NarratorCapability | PoolCapability>({
    narrator: oneNarrator({
      speak: () => Promise.reject(new Error("preview does not speak")),
      time: () => Promise.reject(new Error("preview does not time the sound")),
      tryTime: () => Promise.reject(new Error("preview does not time the sound")),
      predict: (words) => Promise.resolve({ _tag: "Right" as const, right: timing(words) }),
    }),
    pool,
  }),
);
const ok = await preview(capabilities, ROOT, ROOT, await resolvedVideo(project), `${work}/out`, ["1"], false);
/** The peak memory of this program, in bytes. */
function peak(): number {
  if (process.platform !== "linux") return process.resourceUsage().maxRSS * 1024;
  const kb = /^VmHWM:\s+(\d+) kB$/m.exec(readFileSync("/proc/self/status", "utf8"))?.[1];
  if (kb == null) throw new Error("/proc/self/status has no VmHWM line");
  return Number(kb) * 1024;
}
console.log(JSON.stringify({ ok, out, maxRss: peak() }));
