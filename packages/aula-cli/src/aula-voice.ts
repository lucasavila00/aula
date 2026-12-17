// aula-voice for the CLI: the narrator of `aula-voice/node` (aula's engine, aula-voice-tts, the
// model of the browser too) and its weight file, with the effects of the CLI: the files, the
// download, and the line that names a download.

import type { ClockCapability, LogCapability } from "aula-engine/capability";
import type { Capabilities } from "@beff/diy";
import { DEFAULT_VOICE, type NarrationLanguage, type Voice } from "@beff/aula";
import { type AssetsCapability, fault, type HostedFile, type RunStorageCapability, type PinnedFile } from "aula-engine";
import { AULA_VOICE_WEIGHT_FILES, type TextCue, type Narrators } from "aula-voice";
import type { StemFile } from "aula-music";
import {
  narrators,
  voiceFileChecks,
  CUE_TASK,
  cachedAsset,
  type Fetch,
  type AulaVoiceOptions,
  hostedFiles,
  keepingCueTimes,
  pinnedFiles,
  placed,
  type FsCapability,
} from "aula-voice/node";
import { musicStems } from "aula-music/node";
import type * as cue from "aula-voice/cue-task";
import { type TaskRef, taskGroup } from "aula-project";

import type { CueTimesCapability, EnvCapability, ThreadCapability } from "./capabilities.ts";
import { getPoolMemoized, nodeTask } from "./pool-node.ts";

/** The options of the CLI: the files in the asset cache `cache`, and a line for each download of
 * `what`. */
function options(
  capabilities: Capabilities<LogCapability>,
  fetch: Fetch,
  cache: string,
  what: string,
): AulaVoiceOptions {
  return {
    fetch,
    cache,
    downloading: (file) => {
      capabilities.log.err(`Downloading ${file} of ${what}`);
    },
  };
}

/** The narrators of each voice, with their files in the asset cache: the narrators of a worker,
 * lazies of `capabilities.runStorage`. */
export function cachedNarrators(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability | LogCapability>,
  fetch: Fetch,
  cache: string,
): Narrators {
  return narrators(capabilities, options(capabilities, fetch, cache, "aula-voice"));
}

/** The bytes of the pinned file `file` of aula's hosts (a tagger's file), in the asset cache: the
 * first call downloads it. A file that cannot be had is an error that names the URL and the reason. */
export async function hostedBytes(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability | LogCapability>,
  fetch: Fetch,
  cache: string,
  file: PinnedFile,
): Promise<Uint8Array> {
  const [bytes] = await pinnedFiles(capabilities, options(capabilities, fetch, cache, file.name), [file]);
  return bytes ?? fault(`no hosted file ${file.name}`);
}

const SPEAK = nodeTask<typeof cue.speak>(CUE_TASK, "speak");
const TIME = nodeTask<typeof cue.time>(CUE_TASK, "time");
const TRY_TIME = nodeTask<typeof cue.tryTime>(CUE_TASK, "tryTime");
const PREDICT = nodeTask<typeof cue.predict>(CUE_TASK, "predict");
const PREPARE = nodeTask<typeof cue.prepare>(CUE_TASK, "prepare");

/** The narrators on the worker pool, `warm` (a command that narrates calls it first) and `group`. */
export interface PooledNarrators extends Narrators {
  /** Starts one worker of the pool now, and loads aula-voice there, so that its load overlaps the
   * start of the command (the bundle of the project). Not before aula-voice's weight file is
   * there: the first cue gets it. */
  warm(): Promise<void>;
  /** The narrators of a new cue group, on the same pool and files: a cue that fails stops only
   * the cues of its group. The series check gives one group to each video. */
  group(): Narrators;
}

/** The narrators on the worker pool: the narrators of the CLI. Each cue is a task (cue-task.ts of
 * aula-voice) on the next free worker, with the narrator of its voice in that worker,
 * so a caller that gives many cues at once gets them made in parallel, with the same bytes as one
 * process. This process gets the files of the voice before the first cue (it downloads them
 * once), so the workers only read them. A cue that fails stops the other cues of its group that
 * are not done: they fail with its error. The engine of a worker keeps the readings of its cues,
 * and `tryTime` and `predict` keep their results in `cueTimes`: a kept cue is not timed again. */
export function pooledNarrators(
  capabilities: Capabilities<
    | AssetsCapability
    | ClockCapability
    | CueTimesCapability
    | EnvCapability
    | FsCapability
    | LogCapability
    | RunStorageCapability
    | ThreadCapability
  >,
  fetch: Fetch,
  cache: string,
): PooledNarrators {
  const given = options(capabilities, fetch, cache, "aula-voice");
  // The files of each voice, checked once by file, lazies of the process's scope: `files`
  // (`projectNarrator`) and each cue wait for the same check, shared by every group.
  const checked = voiceFileChecks(capabilities, given);
  const files = async (voice: Voice, language: NarrationLanguage): Promise<void> => {
    const result = await checked(voice, language);
    if (result._tag === "Left") {
      const { url, reason } = result.left;
      fault(`cannot download ${url}: ${reason}`, "run the command again; if it fails again, report it");
    }
  };
  /** The narrators whose cues are one new group. */
  const grouped = (): Narrators => {
    const cues = taskGroup(getPoolMemoized(capabilities));
    const run = async <R>(
      task: TaskRef<cue.Cue, R>,
      voice: Voice,
      language: NarrationLanguage,
      words: readonly string[],
      text: TextCue,
    ): Promise<R> => {
      await files(voice, language);
      // Only the fields of the text: a script cue has more, and the task sends its argument.
      const { plain, sentences, sentencePause } = text;
      return cues(task, {
        words,
        voice,
        language,
        text: { plain: [...plain], sentences: Array.from(sentences), sentencePause },
      });
    };
    return keepingCueTimes(
      {
        of: (voice, language) => ({
          speak: (words, text) => run(SPEAK, voice, language, words, text),
          time: (words, text) => run(TIME, voice, language, words, text),
          tryTime: (words, text) => run(TRY_TIME, voice, language, words, text),
          // The predicted clock is aula-voice's, whatever the voice of the run (#1362): the task
          // needs only aula-voice's weight file, of the language of the video.
          predict: (words, text) => run(PREDICT, DEFAULT_VOICE, language, words, text),
        }),
        files: checked,
      },
      capabilities.cueTimes,
    );
  };
  return {
    ...grouped(),
    warm: async () => {
      // Any pinned aula-voice weight file of any language (`AULA_VOICE_WEIGHT_FILES`): the worker
      // then loads the language of the run at its first cue.
      const weights = await placed(capabilities, AULA_VOICE_WEIGHT_FILES);
      if (weights.some((file) => capabilities.fs.existsSync(cachedAsset(cache, file)))) {
        getPoolMemoized(capabilities).warm(1, PREPARE);
      }
    },
    group: grouped,
  };
}

/** The samples of stem files of the music library, in the asset cache: the first call downloads them. */
export function musicStemSamples(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability | LogCapability>,
  fetch: Fetch,
  cache: string,
  files: readonly StemFile[],
): Promise<Int16Array[]> {
  return musicStems(capabilities, options(capabilities, fetch, cache, "aula-ost"), files);
}

/** The bytes of hosted files of aula's hosts, in the asset cache: the first call downloads the
 * missing files. `aula site --copy-assets` copies them into the site, and `aula web` serves them. */
export function hostedFileBytes(
  capabilities: Capabilities<FsCapability | LogCapability>,
  fetch: Fetch,
  cache: string,
  files: readonly HostedFile[],
): Promise<Uint8Array[]> {
  return hostedFiles(capabilities, options(capabilities, fetch, cache, "aula's hosts"), files);
}
