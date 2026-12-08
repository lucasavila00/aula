// aula-voice for the CLI: the narrator of `@beff/aula-narration/node` (aula's engine, aula-tts, the
// model of the browser too) and its weight file, with the effects of the CLI: the files, the
// download, and the line that names a download.

import path from "node:path";

import type { Capabilities } from "@beff/diy";
import { AULA_VOICE_WEIGHTS, type StemFile } from "@beff/aula-narration";
import {
  type AulaVoice,
  aulaVoice,
  CUE_TASK,
  aulaVoiceFolder,
  aulaVoiceWeightFile,
  type Fetch,
  type AulaVoiceOptions,
  musicStemFiles,
  musicStems,
} from "@beff/aula-narration/node";
import type * as cue from "@beff/aula-narration/cue-task";
import { type PoolCapability, type TaskRef, taskGroup } from "@beff/aula-project/pool";

import type { FsCapability, LogCapability } from "./capabilities.ts";
import { nodeTask } from "./pool-node.ts";

/** The options of the CLI: the files in `models/`, and a line for each download of `what`. */
function options(
  capabilities: Capabilities<LogCapability>,
  fetch: Fetch,
  models: string,
  what = "aula-voice",
): AulaVoiceOptions {
  return {
    fetch,
    models,
    downloading: (file) => {
      capabilities.log.err(`Downloading ${file} of ${what}`);
    },
  };
}

/** aula-voice on aula-tts, with its weight file in `models/`. */
export function createAulaVoice(
  capabilities: Capabilities<FsCapability | LogCapability>,
  fetch: Fetch,
  models: string,
): AulaVoice {
  return aulaVoice(capabilities, options(capabilities, fetch, models));
}

const SPEAK = nodeTask<typeof cue.speak>(CUE_TASK, "speak");
const TIME = nodeTask<typeof cue.time>(CUE_TASK, "time");
const TRY_TIME = nodeTask<typeof cue.tryTime>(CUE_TASK, "tryTime");
const PREPARE = nodeTask<typeof cue.prepare>(CUE_TASK, "prepare");

/** aula-voice on the worker pool, and `warm`: a command that narrates calls it first. */
export interface PooledAulaVoice extends AulaVoice {
  /** Starts one worker of the pool now, and loads its narrator, so that its load overlaps the
   * start of the command (the bundle of the project). Not before the weight file is there: the
   * first cue gets it. */
  warm(): void;
}

/** aula-voice on the worker pool: the narrator of the CLI. Each cue is a task (cue-task.ts of
 * @beff/aula-narration) on the next free worker, with the narrator of that worker, so a caller
 * that gives many cues at once gets them made in parallel, with the same bytes as one process.
 * This process gets the weight file before the first cue (it downloads and makes it once), so the
 * workers only read it. A cue that fails stops the other cues that are not done: they fail with
 * its error. `tryTime` keeps the G2P of the cue in the run storage of the worker. */
export function pooledAulaVoice(
  capabilities: Capabilities<FsCapability | LogCapability | PoolCapability>,
  fetch: Fetch,
  models: string,
): PooledAulaVoice {
  let weights: Promise<unknown> | null = null;
  const weightFile = (): Promise<unknown> =>
    (weights ??= aulaVoiceWeightFile(capabilities, options(capabilities, fetch, models)));
  const cues = taskGroup(capabilities.pool);
  const run = async <R>(task: TaskRef<cue.Cue, R>, words: readonly string[]): Promise<R> => {
    await weightFile();
    return cues(task, { words });
  };
  return {
    warm: () => {
      if (capabilities.fs.existsSync(path.join(aulaVoiceFolder(models), AULA_VOICE_WEIGHTS.path))) {
        capabilities.pool.warm(1, PREPARE);
      }
    },
    speak: (words) => run(SPEAK, words),
    time: (words) => run(TIME, words),
    tryTime: (_storage, words) => run(TRY_TIME, words),
  };
}

/** aula-voice's weight file in `models/`: the first call downloads and makes it. */
export function aulaVoiceWeights(
  capabilities: Capabilities<FsCapability | LogCapability>,
  fetch: Fetch,
  models: string,
): () => Promise<Uint8Array> {
  return () => aulaVoiceWeightFile(capabilities, options(capabilities, fetch, models));
}

/** The samples of stem files of the music library, in `models/`: the first call downloads them. */
export function musicStemSamples(
  capabilities: Capabilities<FsCapability | LogCapability>,
  fetch: Fetch,
  models: string,
): (files: readonly StemFile[]) => Promise<Int16Array[]> {
  return (files) => musicStems(capabilities, options(capabilities, fetch, models, "aula-ost"), files);
}

/** The bytes of stem files of the music library, in `models/`: the first call downloads them.
 * `aula web` serves them to its page, and `aula site` writes them beside the page. */
export function musicStemBytes(
  capabilities: Capabilities<FsCapability | LogCapability>,
  fetch: Fetch,
  models: string,
): (files: readonly StemFile[]) => Promise<Uint8Array[]> {
  return (files) => musicStemFiles(capabilities, options(capabilities, fetch, models, "aula-ost"), files);
}
