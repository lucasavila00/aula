// aula-voice for the CLI: the narrator of `@beff/aula-narration/node` (aula's engine, aula-tts, the
// model of the browser too) and its weight file, with the effects of the CLI: the files, the
// download, and the line that names a download.

import path from "node:path";

import type { Capabilities } from "@beff/diy";
import type { Voice } from "@beff/aula-core";
import { fault } from "@beff/aula-core/errors";
import { AULA_VOICE_WEIGHTS, type StemFile, type TextCue } from "@beff/aula-narration";
import {
  type Narrator,
  type Narrators,
  narrators,
  voiceFiles,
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

/** The narrators of each voice, with their files in `models/`: the narrators of a worker. */
export function createNarrators(
  capabilities: Capabilities<FsCapability | LogCapability>,
  fetch: Fetch,
  models: string,
): Narrators {
  return narrators(capabilities, options(capabilities, fetch, models));
}

/** aula-voice on aula-tts, with its weight file in `models/`. */
export function createAulaVoice(
  capabilities: Capabilities<FsCapability | LogCapability>,
  fetch: Fetch,
  models: string,
): Narrator {
  return createNarrators(capabilities, fetch, models).of("aula-voice");
}

const SPEAK = nodeTask<typeof cue.speak>(CUE_TASK, "speak");
const TIME = nodeTask<typeof cue.time>(CUE_TASK, "time");
const TRY_TIME = nodeTask<typeof cue.tryTime>(CUE_TASK, "tryTime");
const PREPARE = nodeTask<typeof cue.prepare>(CUE_TASK, "prepare");

/** The narrators on the worker pool, and `warm`: a command that narrates calls it first. */
export interface PooledNarrators extends Narrators {
  /** Starts one worker of the pool now, and loads aula-voice there, so that its load overlaps the
   * start of the command (the bundle of the project). Not before aula-voice's weight file is
   * there: the first cue gets it. */
  warm(): void;
}

/** The narrators on the worker pool: the narrators of the CLI. Each cue is a task (cue-task.ts of
 * @beff/aula-narration) on the next free worker, with the narrator of its voice in that worker,
 * so a caller that gives many cues at once gets them made in parallel, with the same bytes as one
 * process. This process gets the files of the voice before the first cue (it downloads them
 * once), so the workers only read them. A cue that fails stops the other cues that are not done:
 * they fail with its error. `tryTime` keeps the G2P of the cue in the run storage of the worker. */
export function pooledNarrators(
  capabilities: Capabilities<FsCapability | LogCapability | PoolCapability>,
  fetch: Fetch,
  models: string,
): PooledNarrators {
  const given = options(capabilities, fetch, models);
  const got = new Map<Voice, Promise<void>>();
  const files = (voice: Voice): Promise<void> => {
    const kept =
      got.get(voice) ??
      voiceFiles(capabilities, given, voice).then((result) => {
        if (result._tag === "Left") {
          const { url, reason } = result.left;
          fault(`cannot download ${url}: ${reason}`, "run the command again; if it fails again, report it");
        }
      });
    got.set(voice, kept);
    return kept;
  };
  const cues = taskGroup(capabilities.pool);
  const run = async <R>(
    task: TaskRef<cue.Cue, R>,
    voice: Voice,
    words: readonly string[],
    text: TextCue | undefined,
  ): Promise<R> => {
    await files(voice);
    // Only the fields of the text: a script cue has more, and the task sends its argument.
    const plain = text && { plain: [...text.plain], sentences: Array.from(text.sentences) };
    return cues(task, { words, voice, ...(plain && { text: plain }) });
  };
  return {
    warm: () => {
      if (capabilities.fs.existsSync(path.join(aulaVoiceFolder(models), AULA_VOICE_WEIGHTS.path))) {
        capabilities.pool.warm(1, PREPARE);
      }
    },
    of: (voice) => ({
      speak: (words, text) => run(SPEAK, voice, words, text),
      time: (words, text) => run(TIME, voice, words, text),
      tryTime: (_storage, words, text) => run(TRY_TIME, voice, words, text),
    }),
    files: (voice) => voiceFiles(capabilities, given, voice),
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
