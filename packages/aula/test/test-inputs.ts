// `@beff/aula/test`: the videos of a test run (#1461), of an English project with no project theme. The tests of this
// repository import it. npm does not get it.
import {
  type AulaChapter,
  type LazyVideo,
  resolveChapters,
  resolveVideo,
  type ResolvedVideo,
  type ThemePart,
  type VideoInputs,
  type VideoPart,
  videoRun,
} from "../src/index.ts";
import { pageEngine } from "aula-engine/test";

/** A module with the default export `made`, for a video that a test makes in code. */
export const partOf = (made: unknown): VideoPart => ({
  file: "part.ts",
  load: () => Promise.resolve({ default: made }),
});

/** The inputs of a video of an English project with no theme. */
export const EN: VideoInputs = {
  id: "video",
  title: "Video",
  place: { file: "aula.json", line: 1, col: 1 },
  themes: [],
  thumbnail: partOf(null),
  chapters: [],
  language: "en",
  warningsAreErrors: false,
};

/** What a test gives of a video: its own theme, and its chapters. The others are those of `EN`. */
export interface TestVideo extends Partial<Omit<VideoInputs, "chapters">> {
  readonly theme?: ThemePart | null | undefined;
  readonly chapters?: readonly AulaChapter[] | null | undefined;
}

/** `video`, with its chapters not loaded. */
export const lazyVideo = ({ theme, chapters, ...video }: TestVideo): LazyVideo =>
  resolveVideo({
    ...EN,
    ...video,
    themes: [...(video.themes ?? []), ...(theme == null ? [] : [theme])],
    chapters: (chapters ?? []).map(partOf),
  });

/** `video` in an aula run, with its chapters. */
export async function resolvedVideo(video: TestVideo): Promise<ResolvedVideo> {
  await using _run = await videoRun(await pageEngine());
  return await resolveChapters(lazyVideo(video));
}
