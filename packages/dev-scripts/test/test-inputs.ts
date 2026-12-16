// The inputs of a test run (#1461): an English root with no root theme, the voice that each video
// recommends, and no `--notice`.
import { type AulaVideo, recommendedVoice, resolveVideo, type ResolvedVideo, type VideoInputs } from "@beff/aula";
import type { NarratedChapter } from "aula-voice";

/** The inputs of an English root with no `aula.json` theme. */
const EN: VideoInputs = {
  rootTheme: {},
  language: "en",
  warningsAreErrors: false,
  voice: recommendedVoice,
  notice: undefined,
};

/** `video` alone, resolved for `EN`. */
export const resolvedVideo = (video: AulaVideo): ResolvedVideo => resolveVideo(video, EN);

/** The speech of each cue of `chapter` at its place in its narration (`speechStartFrame`), with
 * silence between: the audio of a chapter with no wait, no clip and no music, at full level. */
export function spokenSamples(chapter: NarratedChapter): Float32Array {
  const samples = new Float32Array(chapter.narration.endFrame);
  for (const [i, cue] of chapter.narration.cues.entries())
    samples.set(chapter.speeches[i]?.samples ?? [], cue.speechStartFrame);
  return samples;
}
