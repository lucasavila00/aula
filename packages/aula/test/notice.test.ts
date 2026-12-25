// The notice of a theme (`theme.picture.notice`, #1319): its text in the notice band at the
// bottom edge of every frame, the title card too. Every video reserves the band, with or without
// a notice: the content stays above it, `toEdge` and `toCorner` take its top as the bottom edge,
// and the facts of the stage give the band to the rules (`notice-overlap` of @beff/aula-method).
import { expect, test } from "vitest";

import {
  AulaChapter,
  AulaPlaylist,
  AulaVideo,
  checkChapter,
  m,
  noticeText,
  paragraph,
  readChapter,
  renderChapter,
  renderScene,
  say,
  resolveVideos,
  show,
  type Card,
  type Rule,
  type Stage,
  AulaThumbnail,
  videoRun,
} from "../src/index.ts";
import {
  estimateNarration,
  type FrameCommands,
  narrationScript,
  OP,
  OP_WORDS,
  getSamplerMemoized,
  readScene,
  type SceneFile,
} from "aula-engine";
import { LAYER } from "./scene.ts";
import { EN, resolvedVideo, lazy } from "./test-inputs.ts";
import type { ResolvedVideo } from "../src/video.ts";
import type { Lazy } from "../src/thumbnail.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

const NOTICE = "Confidential — do not share";

/** A video of one chapter whose one move shows `drawn`, with the part `picture` of a theme. */
async function video(drawn: () => m.Mobject, picture: NonNullable<m.ThemePart["picture"]>): Promise<ResolvedVideo> {
  const chapter = AulaChapter({
    id: "notes",
    heading: say`Notes`,
    metaphor: "a sheet",
    camera: "push-in",
    timeline: () => [
      paragraph({}, {}),
      say`A note fades in near the bottom edge.`,
      show`a note fades in``25%`((s) => {
        s.play(m.FadeIn(drawn()));
      }),
    ],
  });
  return await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "notes",
      music: false,
      title: say`Notes`,
      theme: { picture },
      chapters: [lazy(chapter)],
    }),
  );
}

/** The codes of the findings of chapter `index` of `project`. */
const codes = (project: ResolvedVideo, index: number): (string | null | undefined)[] =>
  checkChapter(project, index, {}).diagnostics.map((d) => d.code);

/** What `read` gives of the stage after each play of chapter `index` of `project`, as a rule of
 * its theme sees it. */
function stages<T>(project: ResolvedVideo, index: number, read: (stage: Stage) => T): T[] {
  const seen: T[] = [];
  const probe: Rule = {
    summary: "A stage is read.",
    options: {},
    create: () => ({ play: (stage) => seen.push(read(stage)) }),
  };
  checkChapter({ ...project, theme: { ...project.theme, rules: { probe } } }, index, {});
  return seen;
}

test("a notice is a text, { text } or false; a video takes the notice of its playlist, and false removes it", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(noticeText(m.theme.picture.notice)).toBeUndefined();
  const chapters: Lazy<AulaChapter>[] = [];
  const plain = AulaVideo({
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
    id: "plain",
    music: false,
    title: say`Plain`,
    chapters,
  });
  const own = AulaVideo({
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
    id: "own",
    music: false,
    title: say`Own`,
    theme: { picture: { notice: { text: "Draft" } } },
    chapters,
  });
  const open = AulaVideo({
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
    id: "open",
    music: false,
    title: say`Open`,
    theme: { picture: { notice: false } },
    chapters,
  });
  const playlist = AulaPlaylist({
    id: "course",
    title: "Course",
    theme: { picture: { notice: NOTICE } },
    videos: [plain, own, open],
  });
  expect(resolveVideos(playlist, EN).videos.map((each) => noticeText(each.theme.picture.notice))).toEqual([
    NOTICE,
    "Draft",
    undefined,
  ]);
  for (const notice of ["", "two\nlines", 3, { text: "" }, { words: "x" }, true]) {
    expect(() =>
      AulaVideo({
        thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
        id: "bad",
        music: false,
        title: say`Bad`,
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a theme from JavaScript, with no types
        theme: { picture: { notice } } as m.ThemePart,
        chapters,
      }),
    ).toThrow(/theme\.picture\.notice/);
  }
});

/** The bottom of a text at the bottom edge and of a text in the bottom right corner, each with
 * a `buff` of 0.3, in a video with the part `picture` of a theme. `toEdge` and `toCorner` do not
 * use the caption band (#1356). The core has no finding for them. */
async function edges(picture: NonNullable<m.ThemePart["picture"]>): Promise<number[]> {
  const bottoms: number[] = [];
  const project = await video(() => {
    const down = m.Text("example values", { fontSize: 20 }).toEdge(m.DOWN, { buff: 0.3 });
    const corner = m.Text("schematic", { fontSize: 20 }).toCorner(m.DR, { buff: 0.3 });
    bottoms.push(down.getBottom()[1], corner.getBottom()[1]);
    return m.VGroup(down, corner);
  }, picture);
  expect(codes(project, 1)).toEqual([]);
  return bottoms;
}

test("toEdge and toCorner take the top of the notice band as the bottom edge, with or without a notice", async () => {
  await using _run = await videoRun(await pageEngine());
  for (const picture of [{}, { notice: NOTICE }]) {
    for (const y of await edges(picture)) expect(y).toBeCloseTo(-m.FRAME_HEIGHT / 2 + 0.4 + 0.3, 6);
  }
});

/** A note in the notice band. */
const low = (): m.Mobject => m.Text("too low", { fontSize: 20 }).moveTo([3, -3.6]);

/** The top of the notice band and of the caption band, after the last play. */
const bands = async (picture: NonNullable<m.ThemePart["picture"]>) =>
  stages(await video(low, picture), 1, (stage) => [stage.noticeBand.high[1], stage.captionBand.high[1]]).at(-1);

test("the stage gives the notice band of every video, with or without a notice, and the caption band (#1356)", async () => {
  await using _run = await videoRun(await pageEngine());
  for (const picture of [{}, { notice: NOTICE }]) {
    expect(await bands(picture)).toEqual([-m.FRAME_HEIGHT / 2 + 0.4, -2]);
  }
});

/** A card that puts a text where the notice is, with no heading. */
const over: Card = (s) => {
  s.play(m.FadeIn(m.Text("over the notice", { fontSize: 16 }).toEdge(m.LEFT, { buff: 0.35 }).setY(-3.8)));
};

/** The cues of chapter `index` of `project`, read from that chapter. */
function chapterCues(project: ResolvedVideo, index: number) {
  const read = readChapter(project, index, {});
  if (read.value == null) throw new Error(`chapter ${index} did not read`);
  return narrationScript(tested, project, [read.value])[index] ?? [];
}

/** The scene of chapter `index` of `project` drawn (0 is the title card). */
function drawnScene(project: ResolvedVideo, index: number): SceneFile {
  const cues = index === 0 ? (narrationScript(tested, project, [])[0] ?? []) : chapterCues(project, index);
  const drawn = renderChapter(project, index, {
    voice: "aula/george",
    narration: estimateNarration(tested, cues, "en"),
  });
  if (!drawn.ok || drawn.value?.scene == null) {
    throw new Error(drawn.diagnostics.map((d) => d.message).join("\n"));
  }
  return drawn.value.scene;
}

/** How many fills of `frame` have the docked colour of the theme: the notice is drawn in it,
 * and so is the docked heading — which a frame without the chrome leaves out. */
function dockedFills(frame: FrameCommands): number {
  const hex = m.theme.picture.docked;
  const rgb = [0, 2, 4].map((at) => Number.parseInt(hex.slice(1 + at, 3 + at), 16) / 255);
  const { words, floats } = frame;
  let count = 0;
  let i = frame.commands;
  while (i < frame.commands + frame.length) {
    const op = words[i];
    if (op === OP.CLEAR) i += OP_WORDS.CLEAR;
    else if (op === OP.FILL || op === OP.STROKE) {
      if ([0, 1, 2].every((k) => Math.abs((floats[i + 9 + k] ?? 0) - (rgb[k] ?? 0)) < 0.01)) count += 1;
      i += op === OP.FILL ? OP_WORDS.FILL : OP_WORDS.STROKE;
    } else if (op === OP.PICTURE) i += OP_WORDS.PICTURE;
    else throw new Error(`unknown op ${String(op)}`);
  }
  return count;
}

test("the notice is on every frame (#1344): the title and chapter cards, a frame without the chrome (the article stills), a paragraph slide and a move frame; a video with no notice has none there", async () => {
  await using _run = await videoRun(await pageEngine());
  const module = await getSamplerMemoized(await pageEngine());
  const text = renderScene((s) => {
    s.add(m.Text("Hello", { color: m.WHITE }));
    s.wait(0.1);
  }, {});
  using words = module.load(text.scene);
  const noticed = await video(() => m.Dot(), { notice: NOTICE });
  const plain = await video(() => m.Dot(), {});
  for (const [project, present] of [
    [noticed, true],
    [plain, false],
  ] as const) {
    // The title card (chapter 0) and chapter 1: the notice is its own layer, with the chrome.
    for (const index of [0, 1]) {
      const scene = drawnScene(project, index);
      const notices = readScene(tested, scene).layers.filter((layer) => (layer.flags & LAYER.NOTICE) !== 0);
      expect(notices.length > 0).toBe(present);
      expect(notices.every((layer) => (layer.flags & LAYER.CHROME) !== 0)).toBe(true);
      using sampler = module.load(scene);
      const last = Math.max(sampler.info.frames - 1, 0);
      // The frame with the chrome, and the frame without it (the article stills): the notice
      // is in both, the docked heading only in the first — with no notice, neither is in the
      // second.
      expect(dockedFills(sampler.frame(last, last)) > 0).toBe(true);
      expect(dockedFills(sampler.frameWithoutChrome(last, last)) > 0).toBe(present);
    }
    // Chapter 1 as slides: a paragraph slide (without the chrome, with its text) and a frame
    // of the move to it, halfway through the chapter — the notice is scaled with the picture
    // in both.
    const scene = drawnScene(project, 1);
    using sampler = module.load(scene);
    const last = Math.max(sampler.info.frames - 1, 0);
    expect(dockedFills(sampler.slide(last, last, false, words, 0)) > 0).toBe(present);
    const mid = Math.floor(last / 2);
    expect(dockedFills(sampler.slide(mid, mid, false, words, 0)) > 0).toBe(present);
  }
});

test("the notice is on the title card and on each chapter card, as chrome: a text over it is a pair of near texts", async () => {
  await using _run = await videoRun(await pageEngine());
  for (const index of [0, 1]) {
    const near = async (picture: NonNullable<m.ThemePart["picture"]>) =>
      stages(await video(() => m.Dot(), picture), index, (stage) => ({
        notice: stage.texts.filter((t) => t.chrome && t.text.includes("Confidential")).length > 0,
        pairs: stage.textPairs(0.06).map(([a, b]) => [a.text, b.text].join(" / ")),
      })).at(-1);
    const noticed = await near({ notice: NOTICE, card: over });
    expect(noticed?.notice).toBe(true);
    expect(noticed?.pairs.some((pair) => pair.includes("Confidential") && pair.includes("overthenotice"))).toBe(true);
    expect(await near({ card: over })).toEqual({ notice: false, pairs: [] });
  }
});
