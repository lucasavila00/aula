// AulaVideo, AulaSeries and AulaChapter (#1023): each is a plain function that returns a plain
// object with a `_tag`. aula recognizes the three values only by the tag: not by a symbol, a
// class or other fields.
import { expect, test } from "vitest";

import {
  AulaChapter,
  AulaSeries,
  AulaVideo,
  isAulaChapter,
  isAulaSeries,
  isAulaVideo,
  say,
  resolveVideos,
} from "../src/index.ts";
import { EN } from "../src/test-inputs.ts";

const chapter = (id: string): AulaChapter =>
  AulaChapter({ id, heading: say`Heading`, metaphor: "a box", camera: "off", timeline: () => [] });

const video = (id: string, chapters: readonly AulaChapter[]): AulaVideo =>
  AulaVideo({ id, title: say`Video`, music: false, chapters });

test("each value is a plain object with its tag and no symbol key", () => {
  const values = [
    [chapter("one"), "AulaChapter"],
    [video("v", [chapter("one")]), "AulaVideo"],
    [AulaSeries({ id: "s", title: "S", videos: [video("v", [chapter("one")])] }), "AulaSeries"],
  ] as const;
  for (const [value, tag] of values) {
    expect(value._tag).toBe(tag);
    expect(Object.getPrototypeOf(value)).toBe(Object.prototype);
    expect(Object.getOwnPropertySymbols(value)).toEqual([]);
  }
});

test("a value keeps its tag after a spread", () => {
  const one = chapter("one");
  const v = video("v", [chapter("one")]);
  const s = AulaSeries({ id: "s", title: "S", videos: [v] });
  expect(isAulaChapter({ ...one })).toBe(true);
  expect(isAulaVideo({ ...v })).toBe(true);
  expect(isAulaSeries({ ...s })).toBe(true);
  const copied = AulaSeries({
    id: "copy",
    title: "Copy",
    videos: [{ ...video("w", [{ ...one }]) }, { ...s }],
  });
  expect(resolveVideos(copied, EN).videos.map((each) => each.id)).toEqual(["w", "v"]);
});

test("a hand-made object with the tag and the fields is accepted", () => {
  const call = new Error("hand-made");
  const handChapter: AulaChapter = {
    _tag: "AulaChapter",
    id: "by-hand",
    heading: "By hand",
    headingParts: [{ text: "By hand" }],
    headingCall: call,
    metaphor: "a box",
    camera: "off",
    timeline: () => [],
    call,
  };
  const madeVideo = video("made", [handChapter]);
  expect(madeVideo.chapters).toEqual([handChapter]);
  const handVideo: AulaVideo = {
    _tag: "AulaVideo",
    id: "hand",
    title: "Hand",
    titleParts: [{ text: "Hand" }],
    titleCall: call,
    storyboard: "",
    chapters: [handChapter],
    draft: false,
    music: false,
    theme: {},
    warningsAreErrors: undefined,
    call,
  };
  const handSeries: AulaSeries = {
    _tag: "AulaSeries",
    id: "inner",
    title: "Inner",
    videos: [handVideo],
    call,
  };
  expect(isAulaVideo(handVideo)).toBe(true);
  expect(isAulaSeries(handSeries)).toBe(true);
  const root = AulaSeries({ id: "root", title: "Root", videos: [madeVideo, handSeries] });
  expect(resolveVideos(root, EN).videos.map((each) => [each.id, each.sections.map((s) => s.id)])).toEqual([
    ["made", []],
    ["hand", ["inner"]],
  ]);
});

test("a value with other fields but no tag is not recognized", () => {
  const { _tag: _chapterTag, ...noTag } = chapter("one");
  expect(isAulaChapter(noTag)).toBe(false);
  const { _tag: _videoTag, ...noVideoTag } = video("v", [chapter("one")]);
  expect(isAulaVideo(noVideoTag)).toBe(false);
  expect(isAulaVideo({ ...video("v", [chapter("one")]), _tag: "AulaSeries" })).toBe(false);
});

test("an entry of videos that is not a video or a series is an error at its index", () => {
  expect(() =>
    AulaSeries({
      id: "s",
      title: "S",
      // @ts-expect-error An entry of videos is a video or a series.
      videos: [video("a", [chapter("one")]), video("b", [chapter("one")]), { id: "c", title: "C" }],
    }),
  ).toThrow(
    expect.objectContaining({
      message: "AulaSeries: videos[2] is not an AulaVideo or an AulaSeries",
      hint: "import the default export of the index.ts of the video or of the series",
    }),
  );
});

test("an entry of chapters that is not a chapter is an error at its index", () => {
  expect(() =>
    // @ts-expect-error An entry of chapters is a chapter.
    video("v", [chapter("one"), { id: "two", heading: "Two", headingParts: [] }]),
  ).toThrow(
    expect.objectContaining({
      message: "AulaVideo: chapters[1] is not an AulaChapter",
      hint: "import the default export of the chapter module",
    }),
  );
});
