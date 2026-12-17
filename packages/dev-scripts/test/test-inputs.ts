// The inputs of a test run (#1461): an English root with no root theme, the voice that each video
// recommends, and no `--notice`.
import {
  type AulaChapter,
  type AulaVideo,
  type Lazy,
  resolveChapters,
  recommendedVoice,
  resolveVideo,
  type ResolvedVideo,
  type VideoInputs,
  videoRun,
} from "@beff/aula";
import type { NarratedChapter } from "aula-voice";
import { nodeEngine } from "@beff/aula/node";

/** The inputs of an English root with no `aula.json` theme. */
export const EN: VideoInputs = {
  rootTheme: {},
  language: "en",
  warningsAreErrors: false,
  voice: recommendedVoice,
  notice: undefined,
};

/** `video` alone, resolved for `EN` in an aula run, with its chapters. */
export async function resolvedVideo(video: AulaVideo): Promise<ResolvedVideo> {
  await using run = await videoRun(await nodeEngine());
  return await resolveChapters(resolveVideo(video, EN));
}

/** `chapter` as a lazy part, for a video that a test makes in code. */
export const lazy =
  (chapter: AulaChapter): Lazy<AulaChapter> =>
  () =>
    Promise.resolve({ default: chapter });

/** The speech of each cue of `chapter` at its place in its narration (`speechStartFrame`), with
 * silence between: the audio of a chapter with no wait, no clip and no music, at full level. */
export function spokenSamples(chapter: NarratedChapter): Float32Array {
  const samples = new Float32Array(chapter.narration.endFrame);
  for (const [i, cue] of chapter.narration.cues.entries())
    samples.set(chapter.speeches[i]?.samples ?? [], cue.speechStartFrame);
  return samples;
}
