// The narrator of the page: each cue is a task on the worker pool (src/pool/page-pool.ts). The
// voices (#934): the first cue of a Phonon voice runs on a worker of its own with Phonon's thread
// build (`cue-threads`), so its first sentence plays sooner; the other cues run on the pool with the
// one-thread build. A page that is not cross-origin isolated after its one isolation reload shows
// the error screen and plays nothing (#1315); there is no fallback voice.

import type { Capabilities } from "@beff/diy";
import type { Voice } from "@beff/aula";
import { once, type RunStorageCapability } from "aula-engine";
import type { ClockCapability, HttpCapability, LogCapability } from "aula-engine/capability";
import type { RunOptions } from "aula-project";
import { VOICES } from "aula-voice";

import { browserTask } from "../pool/tasks.ts";
import { getPoolMemoized, getVoiceLoadsMemoized, narratorWorkers, voiceFile } from "../pool/page-pool.ts";
import type { PageVoice } from "./serve.ts";
import type { FilesCapability, PageAssetsCapability, PageCapability, ThreadCapability } from "../capabilities.ts";

/** What the narrator of the page uses: the worker pool of the page. */
type PoolCapabilities = Capabilities<
  | ClockCapability
  | FilesCapability
  | HttpCapability
  | LogCapability
  | PageAssetsCapability
  | PageCapability
  | RunStorageCapability
  | ThreadCapability
>;

const SPEAK = browserTask("cue", "speak");
const SPEAK_THREADS = browserTask("cue-threads", "speak");

/** The workers of the Phonon voices: each one has a copy of the model, so they are few (the memory
 * of a page is not unbounded, and Firefox does not tell it), at most 2 (`phononWorkers`, #1517).
 * The first one runs the thread build. */
const PHONON_WORKERS = ["phonon-threads", "phonon-1"] as const;

/** The narrator of the page on its worker pool, made on its first use. Each cue tells the load of its voice
 * (`getVoiceLoadsMemoized`). A Phonon cue runs on the Phonon worker with the fewest cues: the first
 * one has the thread build, so a first sentence plays sooner. */
export function getPageNarratorMemoized(capabilities: PoolCapabilities): PageVoice {
  return once(capabilities, "page-narrator", () => pageNarrator(capabilities));
}

function pageNarrator(capabilities: PoolCapabilities): PageVoice {
  /** The cues of the Phonon voices that wait or run on each of their workers. */
  const phononJobs = PHONON_WORKERS.slice(0, narratorWorkers(capabilities).phonon).map(() => 0);
  const run = <R>(spoken: Voice, task: (options: RunOptions, threads: boolean) => Promise<R>, signal: AbortSignal) => {
    if (VOICES[spoken].provider === "aula") return task({ signal }, false);
    const fewest = Math.min(...phononJobs);
    const index = phononJobs.indexOf(fewest);
    phononJobs[index] = fewest + 1;
    return task({ signal, affinity: PHONON_WORKERS[index] ?? "phonon-threads" }, index === 0).finally(() => {
      phononJobs[index] = (phononJobs[index] ?? 1) - 1;
    });
  };
  return {
    speak: async (words, spoken, language, text, signal) => {
      const loads = getVoiceLoadsMemoized(capabilities);
      loads.asked(spoken);
      try {
        const speech = await run(
          spoken,
          (options, threads) =>
            getPoolMemoized(capabilities).run(
              threads ? SPEAK_THREADS : SPEAK,
              { words, voice: spoken, language, text },
              options,
            ),
          signal,
        );
        loads.answered(spoken);
        return speech;
      } finally {
        // A cue that the build dropped (another voice) or that failed: its load no longer shows.
        loads.ended(spoken);
      }
    },
  };
}

/** Downloads and checks the files of `voice` (a pick in the cog menu). The load of the voice
 * shows from now: the download, then the start of the voice, until its first answer. It rejects
 * with what failed: the file and the cause. */
export async function prepareVoice(
  capabilities: Capabilities<
    ClockCapability | FilesCapability | HttpCapability | PageAssetsCapability | PageCapability | RunStorageCapability
  >,
  voice: Voice,
  signal: AbortSignal,
): Promise<void> {
  const stop = new Promise<never>((_, reject) => {
    signal.addEventListener("abort", () => {
      reject(new Error("cancelled"));
    });
  });
  getVoiceLoadsMemoized(capabilities).pick(voice);
  await Promise.race([Promise.all(VOICES[voice].files.map((file) => voiceFile(capabilities, file))), stop]);
}
