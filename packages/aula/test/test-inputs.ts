// `@beff/aula/test`: the videos of a test run (#1461), of an English project with no project theme, and how a test
// draws their chapters. The tests of this repository import it. npm does not get it.
import type {
  AulaChapter,
  AulaIntro,
  LazyVideo,
  ResolvedVideo,
  ThemePart,
  VideoInputs,
  VideoPart,
} from "../src/index.ts";
import { readChapter, renderChapter, resolveChapters, resolveVideo, videoRun } from "../src/commands.ts";
import type { Capabilities } from "@beff/diy";
import { type ChapterText, type RunStorageCapability, stackHost, videoText } from "aula-engine";
import { chapterNarration, narrationScript, pageEngine } from "aula-engine/test";

/** A module with the default export `made`, for a video that a test makes in code. */
export const partOf = (made: unknown): VideoPart => ({
  file: "part.ts",
  load: () => Promise.resolve({ default: made }),
});

/** The inputs of a video of an English project with no theme. */
export const EN: VideoInputs = {
  localId: "video",
  title: "Video",
  place: { id: "aula.json", line: 1, col: 1 },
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

/** What a test gives of a video: its own theme, its intro and its chapters. The others are those of `EN`. */
export interface TestVideo extends Partial<Omit<VideoInputs, "intro" | "chapters" | "themes">> {
  readonly themes?: readonly ThemePart[] | null | undefined;
  readonly theme?: ThemePart | null | undefined;
  readonly intro?: AulaIntro | null | undefined;
  readonly chapters?: readonly AulaChapter[] | null | undefined;
}

/** `video`, with its chapters not loaded. */
export const lazyVideo = ({ theme: own, themes, intro, chapters, ...video }: TestVideo): LazyVideo =>
  resolveVideo({
    ...EN,
    ...video,
    themes: [...(themes ?? []), ...(own == null ? [] : [own])].map((part) => ({ id: "theme.ts", part })),
    intro: intro == null ? null : partOf(intro),
    chapters: (chapters ?? []).map(partOf),
  });

/** `video` in an aula run, with its chapters. */
export async function resolvedVideo(video: TestVideo): Promise<ResolvedVideo> {
  await using _run = await videoRun(await pageEngine());
  return await resolveChapters(lazyVideo(video), {});
}

/** The text of chapter `index` of `project` (0 is the intro). */
export function textOf(project: ResolvedVideo, index: number): ChapterText {
  const { value } = readChapter(project, index, {});
  if (value == null) throw new Error(`chapter ${String(index)} did not read`);
  return value;
}

/** Reads and draws each chapter of `project` with a narration that no narrator made: each cue takes
 * `seconds`, with a word each 0.2 s. `drawn` is called after each chapter. */
export async function drawChapters(
  capabilities: Capabilities<RunStorageCapability>,
  project: ResolvedVideo,
  seconds: number,
  drawn: () => Promise<void> | void,
): Promise<void> {
  const texts = [...project.chapters.keys()].map((index) => textOf(project, index));
  const script = narrationScript(project.language, videoText(project, texts, stackHost(capabilities)));
  for (const index of texts.keys()) {
    const cues = script[index] ?? [];
    const spoken = cues.map((cue) => ({
      samples: seconds * 1000,
      words: Array.from(cue.words, (_, i) => i * 200),
    }));
    const narration = chapterNarration(cues, spoken, 1000);
    const { value } = renderChapter(project, index, { narration });
    if (value == null) throw new Error(`chapter ${String(index)} did not draw`);
    await drawn();
  }
}
