// aula-voice for the CLI: the narrator of `@beff/aula-narration/node` (aula's engine, aula-tts, the
// model of the browser too) and its weight file, with the effects of the CLI: the files, the
// download, and the line that names a download.

import type { Capabilities } from "@beff/diy";
import { DEFAULT_VOICE, type NarrationLanguage, type Voice } from "@beff/aula-core";
import { fault } from "@beff/aula-core/errors";
import { AULA_VOICE_WEIGHT_FILES, type PinnedFile, type StemFile, type TextCue } from "@beff/aula-narration";
import { type Narrator, type Narrators, narrators, voiceFileChecks, CUE_TASK, aulaVoiceWeightFile, cachedAsset, type DownloadTried, type Fetch, type AulaVoiceOptions, keepingCueTimes, pinnedFiles } from "@beff/aula-narration/node";
import { musicStemFiles, musicStems } from "@beff/aula-narration/music-node";
import type * as cue from "@beff/aula-narration/cue-task";
import { type PoolCapability, type TaskRef, taskGroup } from "@beff/aula-video/pool";

import type { CueTimesCapability, LogCapability } from "./capabilities.ts";
import type { FsCapability } from "@beff/aula-video/node";
import { nodeTask } from "./pool-node.ts";

/** Waits `ms` milliseconds: the backoff between tries of a download. */
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** The line of one try of a download of `what`: the try that failed, and whether another follows,
 * or the try that succeeded after a failure (`Downloaded … on try N`, so a recovered run shows
 * the retry worked). The final Left of a failed download is a different text, reported later where
 * the file was asked for; the two are never the same string twice in a row. */
export function downloadTriedLine(tried: DownloadTried, what: string): string {
  if (tried.kind === "downloaded")
    return `Downloaded ${tried.file} of ${what} on try ${String(tried.attempt)} of ${String(tried.tries)}`;
  const next = tried.retrying ? "trying again" : "giving up";
  return (
    `${tried.file} of ${what}: try ${String(tried.attempt)} of ${String(tried.tries)} ` +
    `failed (${tried.reason}); ${next}`
  );
}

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
    sleep,
    cache,
    downloading: (file) => {
      capabilities.log.err(`Downloading ${file} of ${what}`);
    },
    downloadTried: (tried) => {
      capabilities.log.err(downloadTriedLine(tried, what));
    },
  };
}

/** The narrators of each voice, with their files in the asset cache: the narrators of a worker. */
export function createNarrators(
  capabilities: Capabilities<FsCapability | LogCapability>,
  fetch: Fetch,
  cache: string,
): Narrators {
  return narrators(capabilities, options(capabilities, fetch, cache, "aula-voice"));
}

/** aula-voice of `language` on aula-tts, with its weight file in the asset cache. */
export function createAulaVoice(
  capabilities: Capabilities<FsCapability | LogCapability>,
  fetch: Fetch,
  cache: string,
  language: NarrationLanguage,
): Narrator {
  return createNarrators(capabilities, fetch, cache).of("aula/aula", language);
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
  warm(): void;
  /** The narrators of a new cue group, on the same pool and files: a cue that fails stops only
   * the cues of its group. The series check gives one group to each video. */
  group(): Narrators;
}

/** The narrators on the worker pool: the narrators of the CLI. Each cue is a task (cue-task.ts of
 * @beff/aula-narration) on the next free worker, with the narrator of its voice in that worker,
 * so a caller that gives many cues at once gets them made in parallel, with the same bytes as one
 * process. This process gets the files of the voice before the first cue (it downloads them
 * once), so the workers only read them. A cue that fails stops the other cues of its group that
 * are not done: they fail with its error. `tryTime` and `predict` keep the G2P of the cue in the run
 * storage of the worker, and their results in `cueTimes`: a kept cue is not timed again. */
export function pooledNarrators(
  capabilities: Capabilities<CueTimesCapability | FsCapability | LogCapability | PoolCapability>,
  fetch: Fetch,
  cache: string,
): PooledNarrators {
  const given = options(capabilities, fetch, cache, "aula-voice");
  // The files of each voice, checked once by file: `files` (`projectNarrator`) and each cue wait
  // for the same check, shared by every group of this process.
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
    const cues = taskGroup(capabilities.pool);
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
          tryTime: (_storage, words, text) => run(TRY_TIME, voice, language, words, text),
          // The predicted clock is aula-voice's, whatever the voice of the run (#1362): the task
          // needs only aula-voice's weight file, of the language of the video.
          predict: (_storage, words, text) => run(PREDICT, DEFAULT_VOICE, language, words, text),
        }),
        files: checked,
      },
      capabilities.cueTimes,
    );
  };
  return {
    ...grouped(),
    warm: () => {
      // Any pinned aula-voice weight file of any language (`AULA_VOICE_WEIGHT_FILES`): the worker
      // then loads the language of the run at its first cue.
      if (AULA_VOICE_WEIGHT_FILES.some((file) => capabilities.fs.existsSync(cachedAsset(cache, file)))) {
        capabilities.pool.warm(1, PREPARE);
      }
    },
    group: grouped,
  };
}

/** aula-voice's weight file of `language` in the asset cache: the first call downloads it. */
export function aulaVoiceWeights(
  capabilities: Capabilities<FsCapability | LogCapability>,
  fetch: Fetch,
  cache: string,
  language: NarrationLanguage,
): () => Promise<Uint8Array> {
  return () => aulaVoiceWeightFile(capabilities, options(capabilities, fetch, cache, "aula-voice"), language);
}

/** The samples of stem files of the music library, in the asset cache: the first call downloads them. */
export function musicStemSamples(
  capabilities: Capabilities<FsCapability | LogCapability>,
  fetch: Fetch,
  cache: string,
): (files: readonly StemFile[]) => Promise<Int16Array[]> {
  return (files) => musicStems(capabilities, options(capabilities, fetch, cache, "aula-ost"), files);
}

/** The bytes of stem files of the music library, in the asset cache: the first call downloads them.
 * `aula web` serves them to its page. */
export function musicStemBytes(
  capabilities: Capabilities<FsCapability | LogCapability>,
  fetch: Fetch,
  cache: string,
): (files: readonly StemFile[]) => Promise<Uint8Array[]> {
  return (files) => musicStemFiles(capabilities, options(capabilities, fetch, cache, "aula-ost"), files);
}

/** The bytes of pinned files of aula's hosts, in the asset cache: the first call downloads the
 * missing files. `aula site --copy-assets` copies them into the site. */
export function hostedFileBytes(
  capabilities: Capabilities<FsCapability | LogCapability>,
  fetch: Fetch,
  cache: string,
): (files: readonly PinnedFile[]) => Promise<Uint8Array[]> {
  return (files) => pinnedFiles(capabilities, options(capabilities, fetch, cache, "aula's hosts"), files);
}
