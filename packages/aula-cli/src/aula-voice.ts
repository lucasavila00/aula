// The narrator of the CLI: each cue is a task of the worker pool (cue-task.ts of aula-voice), with
// the files of the voice in the asset cache.

import type { ClockCapability, HttpCapability, LogCapability } from "aula-engine/capability";
import type { Capabilities } from "@beff/diy";
import type { NarrationLanguage } from "@beff/aula";
import type { TaskRef } from "aula-project";
import {
  type AssetsCapability,
  type Either,
  fault,
  getCatalogMemoized,
  getEngineMemoized,
  once,
  type RunStorageCapability,
} from "aula-engine";
import type { TextCue, Narrators } from "aula-voice";
import { checkVoiceFiles, CUE_TASK, keptPredict, keptTryTime, type FsCapability } from "aula-voice/node";
import type * as cue from "aula-voice/cue-task";

import type { EnvCapability, ThreadCapability } from "./capabilities.ts";
import { getCloud } from "./cloud.ts";
import { getPoolMemoized, nodeTask } from "./pool-node.ts";

const SPEAK = nodeTask<typeof cue.speak>(CUE_TASK, "speak");
const TIME = nodeTask<typeof cue.time>(CUE_TASK, "time");
const SOUND_TIME = nodeTask<typeof cue.soundTime>(CUE_TASK, "soundTime");
const PREDICT = nodeTask<typeof cue.predict>(CUE_TASK, "predict");
const PREPARE = nodeTask<typeof cue.prepare>(CUE_TASK, "prepare");

/** What the narrator of the CLI uses. */
type PooledCapabilities = Capabilities<
  | AssetsCapability
  | ClockCapability
  | EnvCapability
  | FsCapability
  | HttpCapability
  | LogCapability
  | RunStorageCapability
  | ThreadCapability
>;

/** The worker of the predicted clock of `language`: its cues run there, in order, after its voice
 * start (`getVoiceStartMemoized`). */
const predictWorker = (language: NarrationLanguage): string => `voice:${language}`;

/** The voice start of `language`, kept in `runStorage`: one worker of the pool (`predictWorker`)
 * loads aula-voice of the language, and each predicted cue of the language runs on that worker
 * after it. The start gives no error: the cues give it. */
function getVoiceStartMemoized(
  capabilities: Capabilities<
    AssetsCapability | ClockCapability | EnvCapability | LogCapability | RunStorageCapability | ThreadCapability
  >,
  language: NarrationLanguage,
): Promise<Either<unknown, void>> {
  return once(capabilities, `voice:${language}`, async () => {
    const { defaultVoice } = await getCatalogMemoized(capabilities);
    return getPoolMemoized(capabilities).tryRun(
      PREPARE,
      { voice: defaultVoice, language },
      { affinity: predictWorker(language) },
    );
  });
}

/** The narrators on the worker pool, with the files of the voices in the asset cache `cache` (from
 * their hosts, or from the aula-cloud install of the run: `getCloud`) and the
 * kept cue times in the folder `cues`: the `narrator` of the CLI. Each cue is a task (cue-task.ts
 * of aula-voice) with the narrator of its voice in its worker. A cue of the sound goes to the next
 * free worker, so a caller that gives many cues at once gets them made in parallel, with the same
 * bytes as one process. A predicted cue goes to the one worker of the voice start of its language.
 * This process checks the files of the voice before the first cue (it downloads a missing file
 * once), so the workers only read them. `files` also starts the voice of the language. `tryTime`
 * and `predict` keep their results in `cues`: a kept cue is not timed again. */
export function pooledNarrators(capabilities: PooledCapabilities, cache: string, cues: string): Narrators {
  const files = async (voice: string, language: NarrationLanguage): Promise<void> => {
    const result = await checkVoiceFiles(capabilities, cache, await getCloud(capabilities), voice, language);
    if (result._tag === "Left") {
      const { site } = await getEngineMemoized(capabilities);
      const { hint, message } = site.downloadError(result.left.url, result.left.reason);
      fault(message, hint);
    }
  };
  const run = async <R>(
    task: TaskRef<cue.Cue, R>,
    voice: string,
    language: NarrationLanguage,
    words: readonly string[],
    text: TextCue,
    affinity?: string | null | undefined,
  ): Promise<R> => {
    await files(voice, language);
    // Only the fields of the text: a script cue has more, and the task sends its argument.
    const { plain, sentences, sentencePause } = text;
    const ran = await getPoolMemoized(capabilities).tryRun(
      task,
      {
        words,
        voice,
        language,
        text: { plain: [...plain], sentences: Array.from(sentences), sentencePause },
      },
      { affinity },
    );
    if (ran._tag === "Left") throw ran.left;
    return ran.right;
  };
  return {
    of: (voice, language) => ({
      speak: (words, text) => run(SPEAK, voice, language, words, text),
      time: (words, text) => run(TIME, voice, language, words, text),
      tryTime: (words, text) =>
        keptTryTime(capabilities, cues, voice, language, words, text, () =>
          run(SOUND_TIME, voice, language, words, text),
        ),
      // The predicted clock is aula-voice's, whatever the voice of the run: the task needs only
      // aula-voice's weight file, of the language of the video.
      predict: (words, text) =>
        keptPredict(capabilities, cues, language, words, text, async () => {
          const { defaultVoice } = await getCatalogMemoized(capabilities);
          void getVoiceStartMemoized(capabilities, language);
          return run(PREDICT, defaultVoice, language, words, text, predictWorker(language));
        }),
    }),
    files: async (voice, language) => {
      const result = await checkVoiceFiles(capabilities, cache, await getCloud(capabilities), voice, language);
      if (result._tag === "Right") void getVoiceStartMemoized(capabilities, language);
      return result;
    },
  };
}
