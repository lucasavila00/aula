// The timeline as tagged templates: the types, the text errors, and the notes that `timeline` prints.
import path from "node:path";

import { expect, expectTypeOf, test } from "vitest";

import {
  AulaChapter,
  AulaVideo,
  m,
  paragraph,
  pronounce,
  readChapter,
  say,
  show,
  tagText,
  type OpenMove,
  type Pronounce,
  type TimelineItem,
  type ThemePart,
  AulaThumbnail,
  videoRun,
} from "../src/index.ts";
import {
  estimateNarration,
  getG2pMemoized,
  narrationScript,
  phonemize,
  stackFrames,
  timeline as engineTimeline,
} from "aula-engine";
import { theme as defaultTheme } from "../src/theme.ts";
import { resolvedVideo, lazy } from "./test-inputs.ts";
import { nodeEngine } from "../src/node.ts";

/** The engine of the tests. */
const engine = await getG2pMemoized(await nodeEngine());

/** The line of the call to `here`, in this file. */
const here = (): number => stackFrames(engine, new Error("here"))[1]?.line ?? 0;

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
  frames: (made: Error) => stackFrames(engine, made),
  name: (file: string) => path.basename(file),
  exists: () => true,
};

/** Reads a one-chapter project with this timeline. The snapshots below have the line numbers of
 * this file. */
const read = async (timeline: () => TimelineItem[]) => {
  const chapter = AulaChapter({ id: "timeline", heading: say`Timeline`, metaphor: "a sheet", camera: "off", timeline });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "timeline",
      music: false,
      title: say`Timeline`,
      theme,
      chapters: [lazy(chapter)],
    }),
  );
  const options = { host };
  // The chapter reads here.
  const result = readChapter(project, 1, options);
  return result;
};

/** The first diagnostic of reading this timeline, as `file:line: message`. */
const failure = async (timeline: () => TimelineItem[]): Promise<string> => {
  const d = (await read(timeline)).diagnostics[0];
  return `${d?.location?.file ?? ""}:${String(d?.location?.line)}: ${d?.message ?? ""}`;
};

test("the tags take only a template", async () => {
  await using run = await videoRun(await nodeEngine());
  expectTypeOf(say).parameters.toEqualTypeOf<[TemplateStringsArray, ...Pronounce[]]>();
  expectTypeOf(show).parameters.toEqualTypeOf<[TemplateStringsArray]>();
  expectTypeOf(show`a note``25%`).toEqualTypeOf<OpenMove>();
  expectTypeOf(show`a note``25%`(() => {})).toEqualTypeOf<TimelineItem>();
  const n = 4;
  // @ts-expect-error a string is not a template
  expect(() => say("a plain string")).toThrow("say: write the text as it is");
  // @ts-expect-error a `${…}` is a second argument, and only pronounce goes there
  expect(() => say`the area is ${n}`).toThrowErrorMatchingInlineSnapshot(
    `[AulaError: say: write the text as it is; a \${…} can only be pronounce(written, reading)]`,
  );
  // @ts-expect-error a show text is not spoken: it takes no `${…}`
  expect(() => show`a ${pronounce("GB", { say: "gigabytes" })}`).toThrowErrorMatchingInlineSnapshot(
    `[AulaError: show: write the text as it is, with no \${…}]`,
  );
  // @ts-expect-error the move goes to the open move, not to show
  expect(() => show("a note", () => {})).toThrow("show: write the text as it is");
});

test("a line break in the text is an error at the item", async () => {
  await using run = await videoRun(await nodeEngine());
  const sayLine = here() + 1;
  expect(await failure(() => [paragraph({}, {}), say`one\ntwo`])).toBe(
    `timeline.test.ts:${String(sayLine)}: video timeline, chapter 1: say: write the text on one line`,
  );
  const showLine = here() + 1;
  expect(await failure(() => [paragraph({}, {}), say`ok`, show`one\rtwo``25%`])).toBe(
    `timeline.test.ts:${String(showLine)}: video timeline, chapter 1: show: write the text on one line`,
  );
});

test("reading the text runs no move, and each item has the line of its call", async () => {
  await using run = await videoRun(await nodeEngine());
  let moves = 0;
  const text = (
    await read(() => [
      paragraph({}, {}),
      say`A square, "one" and 'two'.`,
      show`it fades in``25%`(() => {
        moves += 1;
      }),
      say`It holds.`,
      show`it holds``25%`,
    ])
  ).value;
  expect(moves).toBe(0);
  // Vitest transforms the module, so the lines are counted from the paragraph item.
  const first = text?.paragraphs[0]?.place?.line ?? 0;
  const lines = text?.paragraphs.flatMap((p) => [
    ...p.says.map((s) => `+${String(s.place.line - first)} say ${s.text}`),
    ...p.moves.map((move) => `+${String(move.place.line - first)} ${move.done ? "show" : "open"} ${move.note}`),
  ]);
  expect(lines).toMatchInlineSnapshot(`
    [
      "+1 say A square, "one" and 'two'.",
      "+5 say It holds.",
      "+2 show it fades in",
      "+6 open it holds",
    ]
  `);
});

test("a say has one move at most", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(
    await failure(() => [paragraph({}, {}), say`A square.`, show`it fades in``25%`(() => {}), show`it holds``25%`]),
  ).toContain("show: the say above already has a move");
});

test("timeline gives each item with its line, its second and the notes of each paragraph", async () => {
  await using run = await videoRun(await nodeEngine());
  const line = here() + 2;
  const chapterItems = (): TimelineItem[] => [
    paragraph({ mechanism: "a square tiles the plane.", sources: ["notes/a.md", "notes/b.md"] }, {}),
    say`A square with sides of one unit has an area of one.`,
    show`a unit square fades in``25%`(() => {}),
    paragraph({}, {}),
    say`So.`,
    show`it holds``25%`,
  ];
  const text = (await read(chapterItems)).value;
  if (text == null) throw new Error("the chapter did not read");
  const items = engineTimeline(
    engine,
    estimateNarration(
      engine,
      narrationScript(engine, { titleParts: [{ text: "Timeline" }], theme: defaultTheme, language: "en" }, [text])[1] ??
        [],
      "en",
    ),
    text,
    [],
  );
  expect(
    items.map((r) =>
      [
        `${r.place?.file ?? ""}:${String((r.place?.line ?? 0) - line)}`,
        r.seconds?.toFixed(1),
        r.kind,
        r.text,
        r.timing,
        ...r.notes.map((n) => `${n.key}: ${n.values.join(", ")}`),
      ].join(" | "),
    ),
  ).toMatchInlineSnapshot(`
    [
      "timeline.test.ts:0 | 2.0 | paragraph |  |  | mechanism: a square tiles the plane. | sources: notes/a.md, notes/b.md",
      "timeline.test.ts:1 | 2.0 | say | A square with sides of one unit has an area of one. | ",
      "timeline.test.ts:2 | 2.0 | show | a unit square fades in | 25%",
      "timeline.test.ts:3 | 6.6 | paragraph |  | ",
      "timeline.test.ts:4 | 6.6 | say | So. | ",
      "timeline.test.ts:5 | 6.6 | open | it holds | 25%",
    ]
  `);
  // With no narration, every item is there with no second.
  expect(engineTimeline(engine, undefined, text, []).map((r) => r.seconds)).toEqual(items.map(() => undefined));
});

/** An item tag of a kit: the written text of its template. */
const tag = (strings: TemplateStringsArray, ...values: unknown[]) => tagText("note", strings, ...values);

/** `pronounce` called with any values, as plain JavaScript can. */
const loose = (...args: unknown[]): void => {
  Reflect.apply(pronounce, undefined, args);
};

/** The severity and the message of each diagnostic of reading this timeline. */
const errors = async (timeline: () => TimelineItem[]) =>
  (await read(timeline)).diagnostics.map((d) => [d.severity, d.message]);

test("tagText takes only the value of pronounce, and gives the written text", async () => {
  await using run = await videoRun(await nodeEngine());
  const gb = pronounce("GB", { say: "gigabytes" });
  expect(tag`The file is 4 ${gb}.`).toBe("The file is 4 GB.");
  expect(tag`${pronounce("Mobject", { phonemes: { aula: "ˈɛm ˈɒbʤɪkt" } })} and ${gb}`).toBe("Mobject and GB");
  expect(tag`plain`).toBe("plain");
  for (const value of [4, "GB", { written: "GB", reading: { say: "gigabytes" } }, null, undefined]) {
    expect(() => tag`a ${value} b`).toThrow(
      "note: write the text as it is; a ${…} can only be pronounce(written, reading)",
    );
  }
  // Without its values, a tag refuses every `${…}`.
  expect(() => tagText("note", Object.assign(["a ", ""], { raw: ["a ", ""] }))).toThrow(
    "note: write the text as it is, with no ${…}",
  );
});

test("pronounce takes one written word and its reading: a say, phonemes or both", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(pronounce("sin", { say: "sine", phonemes: { aula: "sˈIn" } })).toMatchObject({
    written: "sin",
    reading: { say: "sine", phonemes: { aula: "sˈIn" } },
  });
  const problems = [
    [{ say: "sine", phonemes: "sˈIn" }, "its phonemes are not an object of providers, { aula: string }"],
    [{ words: "sine" }, '"words" is not a key of a reading (say or phonemes)'],
    [{ say: 4 }, "its say is not a string"],
    [{ phonemes: { phonon: "sˈIn" } }, "phonon reads text, not phonemes: its voices say the say of the reading"],
    [{}, "it has no say and no phonemes"],
    ["sine", "it is not an object"],
    [null, "it is not an object"],
  ] as const;
  for (const [reading, problem] of problems) {
    expect(() => loose("sin", reading)).toThrow(`pronounce: the reading of "sin": ${problem}`);
  }
  expect(() => loose(4, { say: "four" })).toThrow("pronounce: the written word must be a string");
});

test("a say keeps the written text and the spoken text", async () => {
  await using run = await videoRun(await nodeEngine());
  const text = (
    await read(() => [
      paragraph({}, {}),
      say`The file is 4 ${pronounce("GB", { phonemes: { aula: "ɡˈɪɡəbˌIts" } })}.`,
      say`The base class is ${pronounce("Mobject", { phonemes: { aula: "ˈɛm ˈɒbʤɪkt" } })}.`,
      say`No change.`,
    ])
  ).value;
  expect(text?.paragraphs[0]?.says.map((s) => [s.text, s.spoken])).toEqual([
    ["The file is 4 GB.", "The file is 4 [GB](/ɡˈɪɡəbˌIts/)."],
    ["The base class is Mobject.", "The base class is [Mobject](/ˈɛm ˈɒbʤɪkt/)."],
    ["No change.", "No change."],
  ]);
  const cue = narrationScript(
    engine,
    { titleParts: [{ text: "Timeline" }], theme: defaultTheme, language: "en" },
    text == null ? [] : [text],
  )[1]?.[1];
  expect(cue?.text).toBe("The file is 4 GB. The base class is Mobject. No change.");
  expect(cue?.words).toEqual([
    ..."The file is 4".split(" "),
    "[GB](/ɡˈɪɡəbˌIts/).",
    ..."The base class is".split(" "),
    "[Mobject](/ˈɛm ˈɒbʤɪkt/).",
    "No",
    "change.",
  ]);
});

test("a reading in words becomes phonemes with the front end of the narrator", async () => {
  await using run = await videoRun(await nodeEngine());
  const text = (await read(() => [paragraph({}, {}), say`Here ${pronounce("sin", { say: "sine" })} is a function.`]))
    .value;
  const spoken = text?.paragraphs[0]?.says[0]?.spoken;
  expect(spoken).toBe(`Here [sin](/${phonemize(engine, "sine", {})}/) is a function.`);
  expect(text?.paragraphs[0]?.says[0]?.text).toBe("Here sin is a function.");
});

test("aula check: a written part that is not one word, or a phoneme not in the token table, is an error", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(await errors(() => [paragraph({}, {}), say`It is ${pronounce("two words", { say: "two" })}.`])).toEqual([
    ["error", 'pronounce: the written part must be one word: "two words"'],
  ]);
  expect(await errors(() => [paragraph({}, {}), say`It is 4${pronounce("GB", { say: "gigabytes" })}.`])).toEqual([
    ["error", 'pronounce: the written part must be one word: "GB"'],
  ]);
  expect(
    await errors(() => [paragraph({}, {}), say`It is ${pronounce("GB", { phonemes: { aula: "gigabytes/" } })}.`]),
  ).toEqual([["error", `pronounce: the reading of "GB" has symbols that are not in Kokoro's token table: "g/"`]]);
});

test("a lead below 0 or not a number is an error at its paragraph", async () => {
  await using run = await videoRun(await nodeEngine());
  for (const lead of [-0.1, Number.NaN, Number.POSITIVE_INFINITY]) {
    const first = async () => await failure(() => [paragraph({}, { lead }), say`A square.`, show`it holds``25%`]);
    expect(await first()).toMatch(
      /^timeline\.test\.ts:\d+: video timeline, chapter 1: paragraph: lead must be a number of 0 or more$/,
    );
  }
});

/** One paragraph with one open move. */
const oneMove = (): TimelineItem[] => [paragraph({}, {}), say`A square.`, show`a square``25%`];

/** The code and the hint of each diagnostic of reading a chapter with these extra fields. */
const cameraCodes = async (fields: Record<string, unknown>) => {
  // @ts-expect-error a chapter of plain JavaScript can leave out `camera` or give another value
  const chapter = AulaChapter({
    id: "timeline",
    heading: say`Timeline`,
    metaphor: "a sheet",
    timeline: oneMove,
    ...fields,
  });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "timeline",
      music: false,
      title: say`Timeline`,
      theme,
      chapters: [lazy(chapter)],
    }),
  );
  return readChapter(project, 1, { host }).diagnostics.map((d) => [d.code, d.hint ?? ""]);
};

test("a chapter needs a camera mode, and the error lists the modes", async () => {
  await using run = await videoRun(await nodeEngine());
  const [none] = await cameraCodes({});
  expect(none?.[0]).toBe("chapter-no-camera");
  for (const mode of ["push-in", "drift", "breathe", "off"]) expect(none?.[1]).toContain(mode);
  expect((await cameraCodes({ camera: "zoom" })).map((c) => c[0])).toEqual(["chapter-bad-camera"]);
  expect((await cameraCodes({ camera: 3 })).map((c) => c[0])).toEqual(["chapter-bad-camera"]);
  expect(await cameraCodes({ camera: "drift" })).toEqual([]);
});

test("paragraph with no argument, and with only its notes, is paragraph with the former defaults passed explicitly", async () => {
  await using run = await videoRun(await nodeEngine());
  const omitted = await read(() => [paragraph(), say`A square.`]);
  const empty = await read(() => [paragraph({}), say`A square.`]);
  const explicit = await read(() => [paragraph({}, {}), say`A square.`]);
  for (const result of [omitted, empty, explicit]) expect(result.diagnostics).toEqual([]);
  expect(omitted.value?.paragraphs[0]?.notes).toEqual(explicit.value?.paragraphs[0]?.notes);
  expect(empty.value?.paragraphs[0]?.notes).toEqual(explicit.value?.paragraphs[0]?.notes);
  expect(omitted.value?.paragraphs[0]?.notes).toEqual([]);
  const noted = await read(() => [paragraph({ mechanism: "a square tiles the plane." }), say`A square.`]);
  const notedExplicit = await read(() => [paragraph({ mechanism: "a square tiles the plane." }, {}), say`A square.`]);
  expect(noted.diagnostics).toEqual([]);
  expect(noted.value?.paragraphs[0]?.notes).toEqual(notedExplicit.value?.paragraphs[0]?.notes);
  expect(noted.value?.paragraphs[0]?.notes).toEqual([{ key: "mechanism", values: ["a square tiles the plane."] }]);
  expect(noted.value?.paragraphs[0]?.says.map((s) => s.text)).toEqual(
    notedExplicit.value?.paragraphs[0]?.says.map((s) => s.text),
  );
});
