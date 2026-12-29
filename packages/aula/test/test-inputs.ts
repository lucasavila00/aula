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
  localId: "video",
  title: "Video",
  place: { file: "aula.json", line: 1, col: 1 },
  themes: [],
  thumbnail: partOf(null),
  chapters: [],
  language: "en",
  warningsAreErrors: false,
};

/** The theme of a video of a test: white and yellow on black. */
export const theme: ThemePart = {
  picture: {
    background: "#000000",
    heading: "#FFFFFF",
    accent: "#FFFF00",
    noticeColor: "#888888",
    headingSize: 52,
    kickerSize: 20,
    noticeSize: 16,
  },
};

/** What a test gives of a video: its own theme, and its chapters. The others are those of `EN`. */
export interface TestVideo extends Partial<Omit<VideoInputs, "chapters" | "themes">> {
  readonly themes?: readonly ThemePart[] | null | undefined;
  readonly theme?: ThemePart | null | undefined;
  readonly chapters?: readonly AulaChapter[] | null | undefined;
}

/** `video`, with its chapters not loaded. */
export const lazyVideo = ({ theme: own, themes, chapters, ...video }: TestVideo): LazyVideo =>
  resolveVideo({
    ...EN,
    ...video,
    themes: [...(themes ?? []), ...(own == null ? [] : [own])].map((part) => ({ file: "theme.ts", part })),
    chapters: (chapters ?? []).map(partOf),
  });

/** `video` in an aula run, with its chapters. */
export async function resolvedVideo(video: TestVideo): Promise<ResolvedVideo> {
  await using _run = await videoRun(await pageEngine());
  return await resolveChapters(lazyVideo(video));
}
