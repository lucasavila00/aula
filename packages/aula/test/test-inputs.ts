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
} from "../src/index.ts";
import { nodeEngine } from "../src/node.ts";

/** The inputs of an English root with no `aula.json` theme. */
export const EN: VideoInputs = {
  rootTheme: {},
  language: "en",
  warningsAreErrors: false,
  voice: recommendedVoice,
  notice: undefined,
};

/** `video` alone, resolved for `EN` (or `inputs`) in an aula run, with its chapters. */
export async function resolvedVideo(video: AulaVideo, inputs?: VideoInputs | null | undefined): Promise<ResolvedVideo> {
  await using run = await videoRun(await nodeEngine());
  return await resolveChapters(resolveVideo(video, inputs ?? EN));
}

/** `chapter` as a lazy part, for a video that a test makes in code. */
export const lazy =
  (chapter: AulaChapter): Lazy<AulaChapter> =>
  () =>
    Promise.resolve({ default: chapter });
