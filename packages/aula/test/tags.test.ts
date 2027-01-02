// AulaChapter (#1023) is a plain function that returns a plain object with a `_tag`. aula recognizes the value only by the
// tag: not by a symbol, a class or other fields.
import { expect, test } from "vitest";

import { AulaChapter, say } from "../src/index.ts";
import { isAulaChapter, resolveChapters, videoRun } from "../src/commands.ts";
import { lazyVideo, partOf, resolvedVideo } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

const chapter = (id: string): AulaChapter =>
  AulaChapter({ id, heading: say`Heading`, metaphor: "a box", ambientMotion: "off", timeline: () => [] });

test("a chapter is a plain object with its tag and no symbol key, and keeps its tag after a spread", async () => {
  await using _run = await videoRun(await pageEngine());
  const one = chapter("one");
  expect(one._tag).toBe("AulaChapter");
  expect(Object.getPrototypeOf(one)).toBe(Object.prototype);
  expect(Object.getOwnPropertySymbols(one)).toEqual([]);
  expect(isAulaChapter({ ...one })).toBe(true);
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
  expect((await resolvedVideo({ chapters: [handChapter] })).chapters[1]).toEqual(handChapter);
});

test("a value with other fields but no tag is not a chapter, and a module with no chapter is an error at its index", async () => {
  await using _run = await videoRun(await pageEngine());
  const { _tag: _chapterTag, ...noTag } = chapter("one");
  expect(isAulaChapter(noTag)).toBe(false);
  const lazy = { ...lazyVideo({}), chapters: [partOf(chapter("one")), partOf(noTag)] };
  const resolved = await resolveChapters(lazy, {});
  expect([...resolved.unloaded]).toEqual([2]);
  expect(() => resolved.chapters[2]?.timeline()).toThrow("the default export of the module is not an AulaChapter");
});
