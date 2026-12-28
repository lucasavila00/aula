// AulaVideo and AulaChapter (#1023): each is a plain function that
// returns a plain object with a `_tag`. aula recognizes the values only by the tag: not by a symbol, a
// class or other fields.
import { expect, test } from "vitest";

import {
  AulaChapter,
  AulaVideo,
  m,
  isAulaChapter,
  isAulaVideo,
  resolveChapters,
  say,
  resolveVideo,
  AulaThumbnail,
  videoRun,
} from "../src/index.ts";
import { EN, lazy } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

const chapter = (id: string): AulaChapter =>
  AulaChapter({ id, heading: say`Heading`, metaphor: "a box", ambientMotion: "off", timeline: () => [] });

const video = (chapters: readonly AulaChapter[]): AulaVideo =>
  AulaVideo({
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
    title: say`Video`,
    music: false,
    chapters: chapters.map(lazy),
  });

test("each value is a plain object with its tag and no symbol key", async () => {
  await using _run = await videoRun(await pageEngine());
  const values = [
    [chapter("one"), "AulaChapter"],
    [video([chapter("one")]), "AulaVideo"],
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
  const v = video([chapter("one")]);
  expect(isAulaChapter({ ...one })).toBe(true);
  expect(isAulaVideo({ ...v })).toBe(true);
  expect(resolveVideo({ ...v, title: "Copy" }, EN)).toMatchObject({ _tag: "LazyVideo", title: "Copy" });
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
    ambientMotion: "off",
    timeline: () => [],
    call,
  };
  const madeVideo = video([handChapter]);
  expect((await resolveChapters(resolveVideo(madeVideo, EN))).chapters).toEqual([handChapter]);
  const handVideo: AulaVideo = {
    _tag: "AulaVideo",
    title: "Hand",
    titleParts: [{ text: "Hand" }],
    titleCall: call,
    storyboard: "",
    chapters: [lazy(handChapter)],
    music: false,
    theme: {},
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
    call,
  };
  expect(isAulaVideo(handVideo)).toBe(true);
  expect(resolveVideo(handVideo, EN).title).toBe("Hand");
});

test("a value with other fields but no tag is not recognized", async () => {
  await using _run = await videoRun(await pageEngine());
  const { _tag: _chapterTag, ...noTag } = chapter("one");
  expect(isAulaChapter(noTag)).toBe(false);
  const { _tag: _videoTag, ...noVideoTag } = video([chapter("one")]);
  expect(isAulaVideo(noVideoTag)).toBe(false);
  expect(isAulaVideo({ ...video([chapter("one")]), _tag: "AulaChapter" })).toBe(false);
});

test("an entry of chapters that is not a function is an error, and a module with no chapter is an error at its index", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(() =>
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      title: say`Video`,
      music: false,
      // @ts-expect-error An entry of chapters is a function that imports a chapter module.
      chapters: [chapter("one")],
    }),
  ).toThrow("AulaVideo: chapters must be a list of functions that import a chapter module");
  const wrong = AulaVideo({
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
    title: say`Video`,
    music: false,
    // @ts-expect-error The default export of a chapter module is a chapter.
    chapters: [lazy(chapter("one")), () => Promise.resolve({ default: { id: "two", heading: "Two" } })],
  });
  const resolved = await resolveChapters(resolveVideo(wrong, EN));
  expect([...resolved.unloaded]).toEqual([2]);
  expect(() => resolved.chapters[1]?.timeline()).toThrow("the chapter module has no AulaChapter as its default export");
});
