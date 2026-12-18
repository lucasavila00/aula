// The narrator of the CLI: each cue is a task of the worker pool (cue-task.ts of aula-voice), with
// the files of the voice in the asset cache.

import type { ClockCapability, HttpCapability, LogCapability } from "aula-engine/capability";
import type { Capabilities } from "@beff/diy";
import { DEFAULT_VOICE, type NarrationLanguage } from "@beff/aula";
import { type AssetsCapability, fault, getCatalogMemoized, type RunStorageCapability } from "aula-engine";
import type { TextCue, Narrators } from "aula-voice";
import {
  checkVoiceFiles,
  CUE_TASK,
  cachedAsset,
  keptPredict,
  keptTryTime,
  placed,
  type FsCapability,
  type CueTimesCapability,
} from "aula-voice/node";
import type * as cue from "aula-voice/cue-task";
import type { TaskRef } from "aula-project";

import type { EnvCapability, ThreadCapability } from "./capabilities.ts";
import { getPoolMemoized, nodeTask } from "./pool-node.ts";

const SPEAK = nodeTask<typeof cue.speak>(CUE_TASK, "speak");
const TIME = nodeTask<typeof cue.time>(CUE_TASK, "time");
const TRY_TIME = nodeTask<typeof cue.tryTime>(CUE_TASK, "tryTime");
const PREDICT = nodeTask<typeof cue.predict>(CUE_TASK, "predict");
const PREPARE = nodeTask<typeof cue.prepare>(CUE_TASK, "prepare");

/** What the narrator of the CLI uses. */
type PooledCapabilities = Capabilities<
  | AssetsCapability
  | ClockCapability
  | CueTimesCapability
  | EnvCapability
  | FsCapability
  | HttpCapability
  | LogCapability
  | RunStorageCapability
  | ThreadCapability
>;

/** The narrators on the worker pool, with the files of the voices in the asset cache `cache`: the
 * `narrator` of the CLI. Each cue is a task (cue-task.ts of aula-voice) on the next free worker,
 * with the narrator of its voice in that worker, so a caller that gives many cues at once gets them
 * made in parallel, with the same bytes as one process. This process gets the files of the voice
 * before the first cue (it downloads them once), so the workers only read them. `tryTime` and
 * `predict` keep their results in `cueTimes`: a kept cue is not timed again. */
export function pooledNarrators(capabilities: PooledCapabilities, cache: string): Narrators {
  const files = async (voice: string, language: NarrationLanguage): Promise<void> => {
    const result = await checkVoiceFiles(capabilities, cache, voice, language);
    if (result._tag === "Left") {
      const { url, reason } = result.left;
      fault(`cannot download ${url}: ${reason}`, "run the command again; if it fails again, report it");
    }
  };
  const run = async <R>(
    task: TaskRef<cue.Cue, R>,
    voice: string,
    language: NarrationLanguage,
    words: readonly string[],
    text: TextCue,
  ): Promise<R> => {
    await files(voice, language);
    // Only the fields of the text: a script cue has more, and the task sends its argument.
    const { plain, sentences, sentencePause } = text;
    return getPoolMemoized(capabilities).run(
      task,
      {
        words,
        voice,
        language,
        text: { plain: [...plain], sentences: Array.from(sentences), sentencePause },
      },
      {},
    );
  };
  return {
    of: (voice, language) => ({
      speak: (words, text) => run(SPEAK, voice, language, words, text),
      time: (words, text) => run(TIME, voice, language, words, text),
      tryTime: (words, text) =>
        keptTryTime(capabilities, voice, language, words, text, () => run(TRY_TIME, voice, language, words, text)),
      // The predicted clock is aula-voice's, whatever the voice of the run: the task needs only
      // aula-voice's weight file, of the language of the video.
      predict: (words, text) =>
        keptPredict(capabilities, language, words, text, () => run(PREDICT, DEFAULT_VOICE, language, words, text)),
    }),
    files: (voice, language) => checkVoiceFiles(capabilities, cache, voice, language),
  };
}

/** Starts one worker of the pool now, and loads aula-voice there, so that its load overlaps the
 * start of the command (the bundle of the project). Not before an aula-voice weight file is in the
 * asset cache `cache`: the first cue gets it. Any language's file will do: the worker loads the
 * language of the run at its first cue. */
export async function warmNarrator(
  capabilities: Capabilities<
    | AssetsCapability
    | ClockCapability
    | EnvCapability
    | FsCapability
    | LogCapability
    | RunStorageCapability
    | ThreadCapability
  >,
  cache: string,
): Promise<void> {
  const { languages } = await getCatalogMemoized(capabilities);
  const weights = await placed(
    capabilities,
    languages.map((row) => row.aulaVoice),
  );
  if (weights.some((file) => capabilities.fs.existsSync(cachedAsset(cache, file)))) {
    getPoolMemoized(capabilities).warm(1, PREPARE);
  }
}
