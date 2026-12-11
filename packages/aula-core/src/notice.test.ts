// The notice of a theme (`theme.picture.notice`, #1319): its text in a band at the bottom edge
// of every frame, the title card too. The content stays above the band: `toEdge` and `toCorner`
// take its top as the bottom edge, and the check warns at content in it (`notice-overlap`).
import { expect, test } from "vitest";

import {
  AulaChapter,
  AulaSeries,
  AulaVideo,
  checkChapter,
  m,
  noticeText,
  paragraph,
  say,
  seriesVideos,
  show,
  type Card,
} from "./index.ts";

const NOTICE = "Confidential — do not share";

/** A video of one chapter whose one move shows `drawn`, with the part `picture` of a theme. */
function video(drawn: () => m.Mobject, picture: NonNullable<m.ThemePart["picture"]>): AulaVideo {
  const chapter = AulaChapter({
    id: "notes",
    heading: say`Notes`,
    metaphor: "a sheet",
    camera: "push-in",
    rows: () => [
      paragraph(),
      say`A note fades in near the bottom edge.`,
      show`a note fades in``25%`((s) => {
        s.play(m.FadeIn(drawn()));
      }),
    ],
  });
  return AulaVideo({ id: "notes", music: false, title: say`Notes`, theme: { picture }, chapters: [chapter] });
}

/** The codes of the findings of chapter `index` of `project`. */
const codes = (project: AulaVideo, index = 1): (string | undefined)[] =>
  checkChapter(project, index).diagnostics.map((d) => d.code);

test("a notice is a text, { text } or false; a video takes the notice of its series, and false removes it", () => {
  expect(noticeText(m.theme.picture.notice)).toBeUndefined();
  const chapters: AulaChapter[] = [];
  const plain = AulaVideo({ id: "plain", music: false, title: say`Plain`, chapters });
  const own = AulaVideo({
    id: "own",
    music: false,
    title: say`Own`,
    theme: { picture: { notice: { text: "Draft" } } },
    chapters,
  });
  const open = AulaVideo({
    id: "open",
    music: false,
    title: say`Open`,
    theme: { picture: { notice: false } },
    chapters,
  });
  const series = AulaSeries({
    id: "course",
    title: "Course",
    theme: { picture: { notice: NOTICE } },
    videos: [plain, own, open],
  });
  expect(seriesVideos(series).videos.map((each) => noticeText(each.video.theme.picture.notice))).toEqual([
    NOTICE,
    "Draft",
    undefined,
  ]);
  for (const notice of ["", "two\nlines", 3, { text: "" }, { words: "x" }, true]) {
    expect(() =>
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a theme from JavaScript, with no types
      AulaVideo({ id: "bad", music: false, title: say`Bad`, theme: { picture: { notice } } as m.ThemePart, chapters }),
    ).toThrow(/theme\.picture\.notice/);
  }
});

/** The bottom of a text at the bottom edge and of a text in the bottom right corner, each with
 * a `buff` of 0.3, in a video with the part `picture` of a theme: the check has no finding. */
function edges(picture: NonNullable<m.ThemePart["picture"]>): number[] {
  const bottoms: number[] = [];
  const project = video(() => {
    const down = m.Text("example values", { fontSize: 20 }).toEdge(m.DOWN, { buff: 0.3 });
    const corner = m.Text("schematic", { fontSize: 20 }).toCorner(m.DR, { buff: 0.3 });
    bottoms.push(down.getBottom()[1], corner.getBottom()[1]);
    return m.VGroup(down, corner);
  }, picture);
  expect(codes(project)).toEqual([]);
  return bottoms;
}

test("with a notice, toEdge and toCorner take the top of the band as the bottom edge", () => {
  for (const y of edges({})) expect(y).toBeCloseTo(-m.FRAME_HEIGHT / 2 + 0.3, 6);
  for (const y of edges({ notice: NOTICE })) expect(y).toBeCloseTo(-m.FRAME_HEIGHT / 2 + 0.4 + 0.3, 6);
});

/** A note in the notice band, in the safe area of a video with no notice. */
const low = (): m.Mobject => m.Text("too low", { fontSize: 20 }).moveTo([3, -3.6]);

test("content in the notice band is a finding (notice-overlap); with no notice the same content is none", () => {
  expect(codes(video(low, {}))).toEqual([]);
  const found = checkChapter(video(low, { notice: NOTICE }), 1).diagnostics;
  expect(found.map((d) => [d.severity, d.code])).toEqual([["warning", "notice-overlap"]]);
  expect(found[0]?.message).toContain("in the notice band");
});

/** A card that puts a text where the notice is, with no heading. */
const over: Card = (s) => {
  s.play(m.FadeIn(m.Text("over the notice", { fontSize: 16 }).toEdge(m.LEFT, { buff: 0.35 }).setY(-3.8)));
};

test("the notice is on the title card and on each chapter card, as chrome: a text over it is an overlap that names it", () => {
  for (const index of [0, 1]) {
    const found = checkChapter(
      video(() => m.Dot(), { notice: NOTICE, card: over }),
      index,
    ).diagnostics;
    expect(found.some((d) => d.code === "layout-overlap" && d.message.includes("Confidential"))).toBe(true);
    const none = checkChapter(
      video(() => m.Dot(), { card: over }),
      index,
    ).diagnostics;
    expect(none.some((d) => d.code === "layout-overlap")).toBe(false);
  }
});
