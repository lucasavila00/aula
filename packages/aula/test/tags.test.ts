// AulaVideo, AulaSeries, AulaLibrary and AulaChapter (#1023): each is a plain function that
// returns a plain object with a `_tag`. aula recognizes the values only by the tag: not by a symbol, a
// class or other fields.
import { expect, test } from "vitest";

import {
  AulaChapter,
  AulaLibrary,
  AulaSeries,
  AulaVideo,
  m,
  isAulaChapter,
  isAulaSeries,
  isAulaVideo,
  resolveChapters,
  say,
  resolveVideo,
  resolveVideos,
  AulaThumbnail,
  videoRun,
} from "../src/index.ts";
import { EN, lazy } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

const chapter = (id: string): AulaChapter =>
  AulaChapter({ id, heading: say`Heading`, metaphor: "a box", camera: "off", timeline: () => [] });

const video = (id: string, chapters: readonly AulaChapter[]): AulaVideo =>
  AulaVideo({
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
    id,
    title: say`Video`,
    music: false,
    chapters: chapters.map(lazy),
  });

test("each value is a plain object with its tag and no symbol key", async () => {
  await using _run = await videoRun(await pageEngine());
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

test("a value keeps its tag after a spread", async () => {
  await using _run = await videoRun(await pageEngine());
  const one = chapter("one");
  const v = video("v", [chapter("one")]);
  const s = AulaSeries({ id: "s", title: "S", videos: [v] });
  expect(isAulaChapter({ ...one })).toBe(true);
  expect(isAulaVideo({ ...v })).toBe(true);
  expect(isAulaSeries({ ...s })).toBe(true);
  const copied = AulaSeries({
    id: "copy",
    title: "Copy",
    videos: [{ ...video("w", [{ ...one }]) }, { ...v }],
  });
  expect(resolveVideos(copied, EN).videos.map((each) => each.id)).toEqual(["w", "v"]);
  const library = AulaLibrary({ id: "l", title: "L", series: [{ ...s }] });
  expect(resolveVideos(library, EN).series.map((each) => each.id)).toEqual(["s"]);
});

test("a hand-made object with the tag and the fields is accepted", async () => {
  await using _run = await videoRun(await pageEngine());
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
  expect((await resolveChapters(resolveVideo(madeVideo, EN))).chapters).toEqual([handChapter]);
  const handVideo: AulaVideo = {
    _tag: "AulaVideo",
    id: "hand",
    title: "Hand",
    titleParts: [{ text: "Hand" }],
    titleCall: call,
    storyboard: "",
    chapters: [lazy(handChapter)],
    draft: false,
    music: false,
    theme: {},
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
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
  const made = AulaSeries({ id: "outer", title: "Outer", videos: [madeVideo] });
  const entry = AulaLibrary({ id: "root", title: "Root", series: [made, handSeries] });
  expect(resolveVideos(entry, EN).videos.map((each) => [each.id, each.series])).toEqual([
    ["made", "outer"],
    ["hand", "inner"],
  ]);
});

test("a value with other fields but no tag is not recognized", async () => {
  await using _run = await videoRun(await pageEngine());
  const { _tag: _chapterTag, ...noTag } = chapter("one");
  expect(isAulaChapter(noTag)).toBe(false);
  const { _tag: _videoTag, ...noVideoTag } = video("v", [chapter("one")]);
  expect(isAulaVideo(noVideoTag)).toBe(false);
  expect(isAulaVideo({ ...video("v", [chapter("one")]), _tag: "AulaSeries" })).toBe(false);
});

test("an entry of videos that is not a video is an error at its index", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(() =>
    AulaSeries({
      id: "s",
      title: "S",
      // @ts-expect-error An entry of videos is a video.
      videos: [video("a", [chapter("one")]), video("b", [chapter("one")]), { id: "c", title: "C" }],
    }),
  ).toThrow(
    expect.objectContaining({
      message: "AulaSeries: videos[2] is not an AulaVideo",
      hint: "import the default export of the module of the video",
    }),
  );
});

test("an entry of chapters that is not a function is an error, and a module with no chapter is an error at its index", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(() =>
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "v",
      title: say`Video`,
      music: false,
      // @ts-expect-error An entry of chapters is a function that imports a chapter module.
      chapters: [chapter("one")],
    }),
  ).toThrow("AulaVideo: chapters must be a list of functions that import a chapter module");
  const wrong = AulaVideo({
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
    id: "v",
    title: say`Video`,
    music: false,
    // @ts-expect-error The default export of a chapter module is a chapter.
    chapters: [lazy(chapter("one")), () => Promise.resolve({ default: { id: "two", heading: "Two" } })],
  });
  const resolved = await resolveChapters(resolveVideo(wrong, EN));
  expect([...resolved.unloaded]).toEqual([2]);
  expect(() => resolved.chapters[1]?.timeline()).toThrow("the chapter module has no AulaChapter as its default export");
});
