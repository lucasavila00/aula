// `@beff/aula/test`: the inputs of a test run (#1461), an English project with no project theme. The tests of this
// repository import it. npm does not get it.
import {
  type AulaChapter,
  type AulaVideo,
  type Lazy,
  resolveChapters,
  resolveVideo,
  type ResolvedVideo,
  type VideoInputs,
  videoRun,
} from "../src/index.ts";
import { pageEngine } from "aula-engine/test";

/** The inputs of the video `video` of an English project with no `aula.json` theme. */
export const EN: VideoInputs = {
  id: "video",
  projectTheme: {},
  language: "en",
  warningsAreErrors: false,
};

/** `video` alone, resolved for `EN` (or `inputs`) in an aula run, with its chapters. */
export async function resolvedVideo(video: AulaVideo, inputs?: VideoInputs | null | undefined): Promise<ResolvedVideo> {
  await using _run = await videoRun(await pageEngine());
  return await resolveChapters(resolveVideo(video, inputs ?? EN));
}

/** `chapter` as a lazy part, for a video that a test makes in code. */
export const lazy =
  (chapter: AulaChapter): Lazy<AulaChapter> =>
  () =>
    Promise.resolve({ default: chapter });
