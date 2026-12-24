// The narrator of the page. Each sentence that a voice speaks in the browser is a task on the worker pool
// (src/pool/page-pool.ts). The voices (#934): the first sentence of a Phonon voice runs on a worker of its
// own with Phonon's thread build (`speech-threads`), so it plays sooner; the other sentences run on the
// pool with the one-thread build. A page that is not cross-origin isolated after its one isolation reload
// shows the error screen and plays nothing (#1315); there is no fallback voice. The final sound of a chapter by a prebuilt
// voice is a file of the host or of the site, which the page reads in parts, and so are the times of a video by the voice: the page reads them, with no
// worker. The player lite (the card of aula-cloud) plays only prebuilt voices.

import type { Capabilities } from "@beff/diy";
import { catalogVoice, type Either, fault, once, type RunStorageCapability, type Voice } from "aula-engine";
import type { PrebuiltSite } from "aula-engine/contract";
import type { ClockCapability, HttpCapability, LogCapability } from "aula-engine/capability";
import type { RunOptions } from "aula-project";
import { FileError } from "aula-ui/crash";

import { browserTask } from "../pool/tasks.ts";
import { getPoolMemoized, getVoiceLoadsMemoized, narratorWorkers, pageCatalog, voiceFile } from "../pool/page-pool.ts";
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

const SPEAK = browserTask("speech", "speak");
const SPEAK_THREADS = browserTask("speech-threads", "speak");

/** The workers of the Phonon voices: each one has a copy of the model, so they are few (the memory
 * of a page is not unbounded, and Firefox does not tell it), at most 2 (`phononWorkers`, #1517).
 * The first one runs the thread build. */
const PHONON_WORKERS = ["phonon-threads", "phonon-1"] as const;

/** The narrator of the page on its worker pool, made on its first use. Each sentence tells the load of its
 * voice (`getVoiceLoadsMemoized`). A Phonon sentence runs on the Phonon worker with the fewest sentences:
 * the first one has the thread build, so a first sentence plays sooner. */
export function getPageNarratorMemoized(capabilities: PoolCapabilities): PageVoice {
  return once(capabilities, "page-narrator", () => pageNarrator(capabilities));
}

function pageNarrator(capabilities: PoolCapabilities): PageVoice {
  /** The sentences of the Phonon voices that wait or run on each of their workers. */
  const phononJobs = PHONON_WORKERS.slice(0, narratorWorkers(capabilities).phonon).map(() => 0);
  const run = <R>(spoken: Voice, task: (options: RunOptions, threads: boolean) => Promise<R>, signal: AbortSignal) => {
    if (spoken.family !== "phonon") return task({ signal }, false);
    const fewest = Math.min(...phononJobs);
    const index = phononJobs.indexOf(fewest);
    phononJobs[index] = fewest + 1;
    return task({ signal, affinity: PHONON_WORKERS[index] ?? "phonon-threads" }, index === 0).finally(() => {
      phononJobs[index] = (phononJobs[index] ?? 1) - 1;
    });
  };
  /** The data of the prebuilt page. */
  const prebuilt = async (): Promise<PrebuiltSite> =>
    (await capabilities.files.files()?.prebuilt()) ?? fault("the page is not prebuilt", "report it");
  /** Reads a part of a final sound. The host answers a range with only these bytes: no other answer is taken, so a host
   * that gives the full file is an error. */
  const read: PageVoice["read"] = async ({ name, first, last }, signal, take) => {
    const url = new URL(name, (await prebuilt()).mixFolder).href;
    const headers = { Range: `bytes=${String(first)}-${String(last)}` };
    const answer = await capabilities.http(url, { headers, signal });
    if (answer.status !== 206 || answer.body == null) {
      await answer.body?.cancel();
      const status = `HTTP ${String(answer.status)}`;
      const reason = answer.ok ? `${status}: the web host must answer range requests with 206` : status;
      throw new FileError(url, new Error(reason));
    }
    let left = last - first + 1;
    for (const reader = answer.body.getReader(); ;) {
      const { done, value } = await reader.read();
      if (done) break;
      left -= value.length;
      take(value);
    }
    if (left !== 0) throw new FileError(url, new Error(`the answer has not the bytes of the range ${headers.Range}`));
  };
  /** The bytes of the file `name` of the times of a video. */
  const timesFile = async (name: string): Promise<Uint8Array<ArrayBuffer>> => {
    const url = new URL(name, (await prebuilt()).mixFolder).href;
    const file = await capabilities.http(url);
    // A new version of a static site does not have the files of the version before it (ADR 43).
    if (!file.ok) throw new FileError(url, new Error(`HTTP ${String(file.status)}`));
    return new Uint8Array(await file.arrayBuffer());
  };
  return {
    read,
    times: async (video, voice) => {
      const { videos } = await prebuilt();
      return timesFile(videos[video]?.times[voice] ?? fault(`no times of ${video} by ${voice}`, "report it"));
    },
    speak: async (sentence, language, id, signal) => {
      if (capabilities.page.player === "lite") throw new Error(`${id} is not a prebuilt voice`);
      const spoken = catalogVoice(await pageCatalog(capabilities), id);
      const loads = getVoiceLoadsMemoized(capabilities);
      loads.asked(spoken);
      try {
        const speech = await run(
          spoken,
          (options, threads) =>
            getPoolMemoized(capabilities).run(
              threads ? SPEAK_THREADS : SPEAK,
              { sentence, voice: id, language },
              options,
            ),
          signal,
        );
        loads.answered(spoken);
        return speech;
      } finally {
        // A sentence that the build dropped (another voice) or that failed: its load no longer shows.
        loads.ended(spoken);
      }
    },
  };
}

/** Downloads and checks the files of the voice `id` (a pick in the cog menu). The load of the voice
 * shows from now: the download, then the start of the voice, until its first answer. A Left is what
 * failed: the file and the cause. */
export async function prepareVoice(
  capabilities: Capabilities<
    ClockCapability | FilesCapability | HttpCapability | PageAssetsCapability | PageCapability | RunStorageCapability
  >,
  id: string,
  signal: AbortSignal,
): Promise<Either<string, void>> {
  const stop = new Promise<Either<string, void>>((resolve) => {
    signal.addEventListener("abort", () => {
      resolve({ _tag: "Left", left: "cancelled" });
    });
  });
  const voice = catalogVoice(await pageCatalog(capabilities), id);
  getVoiceLoadsMemoized(capabilities).pick(voice);
  const files = Promise.all(voice.files.map((file) => voiceFile(capabilities, file))).then((got) => {
    for (const each of got) if (each._tag === "Left") return each;
    return { _tag: "Right" as const, right: undefined };
  });
  return await Promise.race([files, stop]);
}
