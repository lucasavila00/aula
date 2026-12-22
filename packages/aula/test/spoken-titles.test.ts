// The title and the headings take a `say` (#499): the cards and the script show the written text,
// and the narrator speaks the reading of each `pronounce`.
import path from "node:path";

import { expect, test } from "vitest";

import {
  checkChapter,
  checkTitle,
  AulaChapter,
  AulaVideo,
  m,
  paragraph,
  pronounce,
  readChapter,
  say,
  show,
  AulaThumbnail,
  videoRun,
} from "../src/index.ts";
import type { Card } from "../src/engine.ts";
import type { Lexicon } from "aula-engine";
import {
  chapterNarration,
  diagnosticOf,
  narrationScript,
  phonemize,
  getEngine,
  runUserCode,
  scriptMarkdown,
  stackFrames,
} from "aula-engine";
import { type ThemePart } from "../src/index.ts";
import { resolvedVideo, lazy } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

/** The line of the call to `here`, in this file. */
const here = (): number => stackFrames(tested, new Error("here"))[1]?.line ?? 0;

const theme: ThemePart = {
  picture: {
    background: "#000000",
    heading: "#FFFFFF",
    accent: "#FFFF00",
    docked: "#888888",
    headingSize: 52,
    kickerSize: 20,
    dockedSize: 24,
    numberSize: 16,
  },
};

/** Diagnostics name this file by its base name. */
const host = {
  frames: (made: Error) => stackFrames(tested, made),
  name: (file: string) => path.basename(file),
  exists: () => true,
};

const timeline = () => [paragraph({}, {}), say`The pipes are old.`, show`a hold``25%`];

/** The chapter text of chapter 1 and the narration script of a one-chapter project. */
async function script(
  chapter: AulaChapter,
  title: Parameters<typeof AulaVideo>[0]["title"],
  lexicon?: Lexicon | null | undefined,
) {
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "video",
      music: false,
      title,
      theme: m.mergeTheme(theme, { narration: { lexicon: lexicon ?? {} } }),
      chapters: [lazy(chapter)],
    }),
  );
  const read = readChapter(project, 1, { host });
  expect(read.diagnostics).toEqual([]);
  const text = read.value;
  if (text == null) throw new Error("the chapter did not read");
  return { project, text, cues: narrationScript(tested, project, [text]) };
}

test("a title and a heading with pronounce show the written text and speak the reading", async () => {
  await using _run = await videoRun(await pageEngine());
  const chapter = AulaChapter({
    id: "why-lead-pipes-failed",
    heading: say`Why ${pronounce("lead", { say: "led" })} pipes failed`,
    metaphor: "a pipe under a street",
    camera: "off",
    timeline,
  });
  const { project, text, cues } = await script(
    chapter,
    say`The ${pronounce("GB", { phonemes: { aula: "ɡɹˈAt bɹˈɪtᵊn" } })} story`,
  );
  // The written text: the project, the chapter text, the cues and the script.
  expect(project.title).toBe("The GB story");
  expect(chapter.heading).toBe("Why lead pipes failed");
  expect(text.heading).toBe("Why lead pipes failed");
  expect(cues[0]?.[0]?.text).toBe("The GB story.");
  expect(cues[1]?.[0]?.text).toBe("Why lead pipes failed.");
  expect(scriptMarkdown(tested, project.title, [text])).toContain("# The GB story\n");
  expect(scriptMarkdown(tested, project.title, [text])).toContain("## Why lead pipes failed\n");
  // The spoken words: each pronounce word in misaki's inline form, one word for each written word.
  expect(cues[0]?.[0]?.words).toEqual(["The", "[GB](/ɡɹˈAt bɹˈɪtᵊn/)", "story."]);
  expect(cues[1]?.[0]?.words).toEqual(["Why", `[lead](/${phonemize(tested, "led", {})}/)`, "pipes", "failed."]);
  expect(text.headingSpoken).toBe(`Why [lead](/${phonemize(tested, "led", {})}/) pipes failed`);
});

test("the title card and the chapter card draw the written text", async () => {
  await using _run = await videoRun(await pageEngine());
  const drawn: string[] = [];
  const card: Card = (_s, heading) => {
    drawn.push(heading.title);
  };
  const chapter = AulaChapter({
    id: "why-lead-pipes-failed",
    heading: say`Why ${pronounce("lead", { say: "led" })} pipes failed`,
    metaphor: "a pipe",
    camera: "off",
    timeline,
  });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "video",
      music: false,
      title: say`The ${pronounce("GB", { say: "Great Britain" })} story`,
      theme: m.mergeTheme(theme, { picture: { card } }),
      chapters: [lazy(chapter)],
    }),
  );
  expect(checkChapter(project, 0, { host }).diagnostics).toEqual([]);
  expect(checkChapter(project, 1, { host }).diagnostics).toEqual([]);
  expect(drawn).toEqual(["The GB story", "Why lead pipes failed"]);
});

test("pronounce comes before the project lexicon in the title and in a heading", async () => {
  await using _run = await videoRun(await pageEngine());
  const lexicon: Lexicon = { GB: { say: "gigabytes" } };
  const chapter = AulaChapter({
    id: "gb-and-gb",
    heading: say`${pronounce("GB", { say: "Great Britain" })} and GB`,
    metaphor: "a map",
    camera: "off",
    timeline,
  });
  const { cues } = await script(chapter, say`${pronounce("GB", { say: "Great Britain" })} and GB`, lexicon);
  const expected = [
    `[GB](/${phonemize(tested, "Great Britain", {})}/)`,
    "and",
    `[GB](/${phonemize(tested, "gigabytes", {})}/).`,
  ];
  expect(cues[0]?.[0]?.words).toEqual(expected);
  expect(cues[1]?.[0]?.words).toEqual(expected);
});

test("a heading has the same spoken text and phonemes as the same words in a say item", async () => {
  await using _run = await videoRun(await pageEngine());
  const chapter = AulaChapter({
    id: "why-lead-pipes-failed",
    heading: say`Why ${pronounce("lead", { say: "led" })} pipes failed.`,
    metaphor: "a pipe",
    camera: "off",
    timeline: () => [paragraph({}, {}), say`Why ${pronounce("lead", { say: "led" })} pipes failed.`, show`a hold``25%`],
  });
  const { cues } = await script(chapter, say`Pipes`);
  const [heading, cue] = [cues[1]?.[0], cues[1]?.[1]];
  if (heading == null || cue == null) throw new Error("no cue");
  expect(heading.text).toBe(cue?.text);
  expect(heading.words).toEqual(cue?.words);
  expect(phonemize(tested, heading.words.join(" "), {})).toBe(phonemize(tested, cue?.words.join(" ") ?? "", {}));
});

test("a say with no pronounce is one part with no reading", async () => {
  await using _run = await videoRun(await pageEngine());
  const chapter = AulaChapter({ id: "summary", heading: say`Summary`, metaphor: "a sheet", camera: "off", timeline });
  const { project, text, cues } = await script(chapter, say`Pipes`);
  expect(project.titleParts).toEqual([{ text: "Pipes" }]);
  expect(chapter.headingParts).toEqual([{ text: "Summary" }]);
  expect(text.headingSpoken).toBe("Summary");
  expect(cues.map((c) => c.slice(0, 1).map((cue) => [cue.text, cue.words]))).toEqual([
    [["Pipes.", ["Pipes."]]],
    [["Summary.", ["Summary."]]],
  ]);
});

test("the word time of a pronounce word of a title and of a heading is on its written word", async () => {
  await using _run = await videoRun(await pageEngine());
  const chapter = AulaChapter({
    id: "why-lead-pipes-failed",
    heading: say`Why ${pronounce("lead", { say: "led" })} pipes failed`,
    metaphor: "a pipe",
    camera: "off",
    timeline,
  });
  const { cues } = await script(chapter, say`The ${pronounce("GB", { say: "Great Britain" })} story`);
  for (const cue of [cues[0]?.[0], cues[1]?.[0]]) {
    if (cue == null) throw new Error("no cue");
    // The narrator gives the start of each word of the cue: word i at second i / 2.
    const words = Uint32Array.from(cue.words, (_, i) => i * 500);
    const narration = chapterNarration(tested, [cue], [{ samples: 3000, words }], 1000);
    const first = narration.cues[0]?.speechStartFrame ?? 0;
    expect(narration.cues[0]?.words.map((w) => [w.text, w.startFrame])).toEqual(
      cue.text.split(" ").map((w, i) => [w, first + i * 500]),
    );
  }
});

test("a title or a heading that is not a say does not compile, and is an error with the fix", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(() =>
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "video",
      music: false,
      // @ts-expect-error A show is not a title.
      title: show`a note``25%`,
      chapters: [],
    }),
  ).toThrow("AulaVideo: write title: say`…`");
  expect(() =>
    AulaChapter({
      id: "paragraph",
      // @ts-expect-error A paragraph is not a heading.
      heading: paragraph({}, {}),
      metaphor: "a sheet",
      camera: "off",
      timeline,
    }),
  ).toThrow("AulaChapter: write heading: say`…`");
});

test("aula check: a bad pronounce of the title is an error at the line of its say", async () => {
  await using _run = await videoRun(await pageEngine());
  const titleLine = here() + 1;
  const title = say`The ${pronounce("lead pipes", { say: "led pipes" })} ${pronounce("GB", { phonemes: { aula: "ɡ/b" } })} ${pronounce("x", { say: "" })}`;
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "video",
      music: false,
      title,
      chapters: [],
    }),
  );
  expect(checkTitle(project, { host }).map((d) => [d.message, d.location?.file, d.location?.line])).toEqual(
    [
      'pronounce: the written part must be one word: "lead pipes"',
      `pronounce: the reading of "GB" has symbols that are not in Kokoro's token table: "/"`,
      'pronounce: the reading of "x" has no phonemes',
    ].map((message) => [message, "spoken-titles.test.ts", titleLine]),
  );
  // A plain string has no problem.
  expect(
    checkTitle(
      await resolvedVideo(
        AulaVideo({
          thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
          id: "pipes",
          music: false,
          title: say`Pipes`,
          chapters: [],
        }),
      ),
      { host },
    ),
  ).toEqual([]);
});

test("aula check: a bad pronounce of a heading is an error at the line of its say", async () => {
  await using _run = await videoRun(await pageEngine());
  const headingLine = here() + 1;
  const heading = say`The ${pronounce("lead pipes", { say: "led pipes" })} ${pronounce("GB", { phonemes: { aula: "ɡ/b" } })}`;
  const chapter = AulaChapter({
    id: "the-lead-pipes-gb",
    heading,
    metaphor: "a pipe",
    camera: "off",
    timeline,
  });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "pipes",
      music: false,
      title: say`Pipes`,
      theme,
      chapters: [lazy(chapter)],
    }),
  );
  const read = readChapter(project, 1, { host });
  expect(read.diagnostics.map((d) => [d.message, d.location?.file, d.location?.line])).toEqual(
    [
      'pronounce: the written part must be one word: "lead pipes"',
      `pronounce: the reading of "GB" has symbols that are not in Kokoro's token table: "/"`,
    ].map((message) => [message, "spoken-titles.test.ts", headingLine]),
  );
});

test("aula check: an empty or unpronounceable title, heading or paragraph is an error at its line", async () => {
  await using _run = await videoRun(await pageEngine());
  const emptyTitleLine = here() + 1;
  const emptyTitleSay = say``;
  const emptyTitle = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "video",
      music: false,
      title: emptyTitleSay,
      chapters: [],
    }),
  );
  expect(checkTitle(emptyTitle, { host }).map((d) => [d.message, d.location?.file, d.location?.line])).toEqual([
    ["AulaVideo: empty title", "spoken-titles.test.ts", emptyTitleLine],
  ]);

  const dotsTitleLine = here() + 1;
  const dotsTitleSay = say`...`;
  const dotsTitle = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "video",
      music: false,
      title: dotsTitleSay,
      chapters: [],
    }),
  );
  expect(checkTitle(dotsTitle, { host }).map((d) => [d.message, d.location?.file, d.location?.line])).toEqual([
    ['AulaVideo: title "..." has no spoken words', "spoken-titles.test.ts", dotsTitleLine],
  ]);

  const headingLine = here() + 1;
  const heading = say`...`;
  const paragraphLine = here() + 2;
  // oxlint-disable-next-line unicorn/consistent-function-scoping -- the test reads the line of its paragraph here
  const badTimeline = () => [paragraph({}, {}), say`...`, show`hold``25%`];
  const badChapter = AulaChapter({
    id: "dots",
    heading,
    metaphor: "a pipe",
    camera: "off",
    timeline: badTimeline,
  });
  const read = readChapter(
    await resolvedVideo(
      AulaVideo({
        thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
        id: "pipes",
        music: false,
        title: say`Pipes`,
        theme,
        chapters: [lazy(badChapter)],
      }),
    ),
    1,
    {
      host,
    },
  );
  expect(read.value).toBeDefined();
  expect(
    getEngine(tested)
      .engine.check(
        "en",
        read.value ?? {
          heading: "",
          headingSpoken: "",
          headingPlain: [],
          headingReaders: [],
          metaphor: "",
          paragraphs: [],
        },
      )
      .map((d) => [d.message, d.location?.file, d.location?.line]),
  ).toEqual([
    ['AulaChapter: heading "..." has no spoken words', "spoken-titles.test.ts", headingLine],
    ['paragraph "..." has no spoken words', "spoken-titles.test.ts", paragraphLine],
  ]);
});

test("a plain string title or heading is an error at the line of its call, with the fix", async () => {
  await using _run = await videoRun(await pageEngine());
  let titleLine = 0;
  const title = diagnosticOfCall(() => {
    titleLine = here() + 1;
    return AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "video",
      music: false,
      // @ts-expect-error A title is a say.
      title: "Pipes",
      chapters: [],
    });
  });
  let headingLine = 0;
  const heading = diagnosticOfCall(() => {
    headingLine = here() + 2;
    // @ts-expect-error A heading is a say.
    return AulaChapter({ id: "summary", heading: "Summary", metaphor: "a sheet", camera: "off", timeline });
  });
  expect([title, heading].map((d) => [d.code, d.message, d.hint, d.location?.file, d.location?.line])).toEqual([
    [
      "api-error",
      "AulaVideo: write title: say`…`, not a string",
      "title: say`Pipes`",
      "spoken-titles.test.ts",
      titleLine,
    ],
    [
      "api-error",
      "AulaChapter: write heading: say`…`, not a string",
      "heading: say`Summary`",
      "spoken-titles.test.ts",
      headingLine,
    ],
  ]);
});

test("a title reading the narrator cannot read fails the narration script, not spoken as written", async () => {
  await using _run = await videoRun(await pageEngine());
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "video",
      music: false,
      // A say of more than 4,300 digits is one misaki cannot read.
      title: say`The ${pronounce("lead", { say: "9".repeat(4301) })} story`,
      chapters: [],
    }),
  );
  expect(diagnosticOfCall(() => narrationScript(tested, project, [])).code).toBe("misaki-read-error");
});

/** The diagnostic of the error that `run` throws. It is at the end of the file, so the lines
 * that the tests above name do not move. */
function diagnosticOfCall(run: () => unknown) {
  const thrown = runUserCode(run);
  return diagnosticOf(tested, thrown._tag === "Left" ? thrown.left : undefined, "", host);
}
