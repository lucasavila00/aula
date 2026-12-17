// The storyboard rules of the method (#692, #1392): more than two spoken lines per picture,
// several bare says, a paragraph with no move, a chapter with no metaphor, and an embed after a
// say that does not end a sentence. Assert on `code`, never on `message`.
import path from "node:path";

import { expect, test } from "vitest";

import {
  AulaChapter,
  AulaVideo,
  m,
  checkChapter,
  paragraph,
  say,
  show,
  type ChapterFacts,
  type ParagraphFacts,
  type TimelineItem,
  type ThemePart,
  AulaThumbnail,
  videoRun,
} from "@beff/aula";
import { getG2pMemoized, stackFrames } from "aula-engine";

import { rules } from "../../src/rules/index.ts";
import { embedNoSentence } from "../../src/rules/story.ts";
import { lazy, resolvedVideo } from "../test-inputs.ts";
import { nodeEngine } from "@beff/aula/node";

/** The engine of the tests. */
const engine = await getG2pMemoized(await nodeEngine());

const theme: ThemePart = {
  ruleSet: rules,
  picture: { background: "#000000", heading: "#FFFFFF", accent: "#FFFF00", docked: "#888888" },
  page: { slides: false },
};

const host = {
  frames: (made: Error) => stackFrames(engine, made),
  name: (file: string) => path.basename(file),
  exists: () => true,
};

/** The codes of `aula check` on a chapter with this timeline. */
const codesOf = async (timeline: () => TimelineItem[], metaphor: string): Promise<string[]> => {
  const chapter = AulaChapter({ id: "sparse", heading: say`Sparse`, metaphor, camera: "off", timeline });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "sparse",
      music: false,
      title: say`Sparse`,
      theme,
      chapters: [lazy(chapter)],
    }),
  );
  return checkChapter(project, 1, { host }).diagnostics.map((d) => d.code ?? "");
};

test("a chapter with one say per show has no sparse-picture warning", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(
    await codesOf(
      () => [
        paragraph({}, {}),
        say`A square appears.`,
        show`a square``25%`(() => {}),
        say`Then a circle joins it.`,
        show`a circle``25%`(() => {}),
      ],
      "a sheet",
    ),
  ).toEqual([]);
});

test("more than two spoken lines per picture is sparse-pictures", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(
    await codesOf(
      () => [
        paragraph({}, {}),
        say`One line names the square.`,
        show`a square``25%`(() => {}),
        say`Two keeps the same picture.`,
        say`Three still has no change.`,
        say`Four is still the first picture.`,
      ],
      "a sheet",
    ),
  ).toEqual(expect.arrayContaining(["sparse-pictures", "held-picture-says"]));
});

test("one bare say between shows is allowed", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(
    await codesOf(
      () => [
        paragraph({}, {}),
        say`A square appears on the left of the screen.`,
        show`a square``25%`(() => {}),
        say`It stays while we name it.`,
        say`Then a circle joins the square on the right.`,
        show`a circle``25%`(() => {}),
      ],
      "a sheet",
    ),
  ).toEqual([]);
});

test("a paragraph with no move, and a chapter with no metaphor", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(
    await codesOf(
      () => [
        paragraph({}, {}),
        say`A square appears.`,
        show`a square``25%`(() => {}),
        paragraph({}, {}),
        say`It stays.`,
      ],
      " ",
    ),
  ).toEqual(["paragraph-no-move", "no-metaphor"]);
});

const at = (line: number) => ({ file: "chapter.ts", line, col: 1 });

/** A paragraph of `says`, with an embed under say `embed`. */
function withEmbed(says: readonly string[], embed: number): ParagraphFacts {
  return {
    place: at(1),
    index: 0,
    notes: {},
    says: says.map((text, i) => ({ place: at(2 + i), text, spoken: text, plain: [], readers: [] })),
    moves: [],
    embeds: [{ place: at(9), note: "a clip", path: "a.mp4", kind: "video", frames: 60, say: embed }],
  };
}

/** The messages of the `paragraph` hook of `embedNoSentence` on `p`. */
function embedFindings(p: ParagraphFacts): string[] {
  const out: string[] = [];
  const chapter: ChapterFacts = {
    heading: "Clips",
    headingSpoken: "Clips",
    headingPlain: [],
    headingReaders: [],
    metaphor: "a reel",
    paragraphs: [],
    number: 1,
    count: 1,
    exists: () => true,
  };
  embedNoSentence.create(embedNoSentence.options).paragraph?.(p, chapter, (f) => {
    out.push(`${String(f.at?.line)}: ${f.message}`);
  });
  return out;
}

test("an embed after a say that does not end a sentence warns at the embed", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(embedFindings(withEmbed(["A line ends there."], 0))).toEqual([]);
  expect(embedFindings(withEmbed(["Watch the clip!"], 0))).toEqual([]);
  expect(embedFindings(withEmbed(["A line ends,"], 0))).toEqual(["9: embed: the say above does not end a sentence"]);
});
