// The inputs of a test run (#1461): an English repository with no repository theme.
import {
  type AulaChapter,
  type AulaVideo,
  type Lazy,
  resolveChapters,
  resolveVideo,
  type ResolvedVideo,
  type VideoInputs,
  videoRun,
} from "@beff/aula";
import { pageEngine } from "aula-engine/test";

/** The inputs of an English repository with no `aula.json` theme. */
export const EN: VideoInputs = {
  repositoryTheme: {},
  language: "en",
  warningsAreErrors: false,
};

/** `video` alone, resolved for `inputs` (the English inputs by default) in an aula run, with its
 * chapters. */
export async function resolvedVideo(video: AulaVideo, inputs?: VideoInputs | null | undefined): Promise<ResolvedVideo> {
  await using _run = await videoRun(await pageEngine());
  return await resolveChapters(resolveVideo(video, inputs ?? EN));
}

/** `chapter` as a lazy part, for a video that a test makes in code. */
export const lazy =
  (chapter: AulaChapter): Lazy<AulaChapter> =>
  () =>
    Promise.resolve({ default: chapter });
