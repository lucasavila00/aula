// The timeline as tagged templates: the types, and the text errors.
import path from "node:path";

import { expect, expectTypeOf, test } from "vitest";

import {
  AulaChapter,
  paragraph,
  pronounce,
  say,
  show,
  tagText,
  type OpenMove,
  type Pronounce,
  type TimelineItem,
} from "../src/index.ts";
import { readChapter, videoRun } from "../src/commands.ts";
import { stackFrames } from "aula-engine";
import { resolvedVideo, theme } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

/** The line of the call to `here`, in this file. */
const here = (): number => stackFrames(tested, new Error("here"))[1]?.line ?? 0;

/** Diagnostics name this file by its base name. */
const host = {
  frames: (made: Error) => stackFrames(tested, made),
  name: (file: string) => path.basename(file),
  exists: () => true,
};

/** Reads a one-chapter project with this timeline. The snapshots below have the line numbers of
 * this file. */
const read = async (timeline: () => TimelineItem[]) => {
  const chapter = AulaChapter({
    id: "timeline",
    heading: say`Timeline`,
    metaphor: "a sheet",
    ambientMotion: "off",
    timeline,
  });
  const project = await resolvedVideo({ title: "Timeline", theme, chapters: [chapter] });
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
  await using _run = await videoRun(await pageEngine());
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
  expect(() => show`a ${pronounce("GB", { ipa: "ˈɡɪɡəˌbaɪts" })}`).toThrowErrorMatchingInlineSnapshot(
    `[AulaError: show: write the text as it is, with no \${…}]`,
  );
  // @ts-expect-error the move goes to the open move, not to show
  expect(() => show("a note", () => {})).toThrow("show: write the text as it is");
});

test("a backslash in the source escapes only a backtick, a backslash and $", async () => {
  await using _run = await videoRun(await pageEngine());
  const sayLine = here() + 1;
  expect(await failure(() => [paragraph({}, {}), say`one\ntwo`])).toBe(
    `timeline.test.ts:${String(sayLine)}: say: the text has the escape \\ntwo`,
  );
  const showLine = here() + 1;
  expect(await failure(() => [paragraph({}, {}), say`ok`, show`the \alpha``25%`])).toBe(
    `timeline.test.ts:${String(showLine)}: show: the text has the escape \\alpha`,
  );
  for (const [text, escape] of [
    [() => tag`the \theta grows`, "\\theta"],
    [() => tag`and\or`, "\\or"],
    [() => tag`caf\u00e9`, "\\u00e9"],
    [() => tag`\\ and \-`, "\\-"],
  ] as const) {
    expect(text).toThrow(`note: the text has the escape ${escape}`);
  }
  expect(tag`a \`b\`, \\alpha and \$5`).toBe("a `b`, \\alpha and $5");
});

test("a control character in the text is an error, also in the written word of pronounce", async () => {
  await using _run = await videoRun(await pageEngine());
  const typed = (text: string) => () => tag(Object.assign([text], { raw: [text] }));
  expect(typed("one\ntwo")).toThrow('note: the text has the control character "\\n"');
  expect(typed("one\ttwo")).toThrow('note: the text has the control character "\\t"');
  expect(() => tag`the ${pronounce("\beta", { ipa: "ˈbiːtə" })}`).toThrow('the text has the control character "\\b"');
});

test("reading the text runs no move, and each item has the line of its call", async () => {
  await using _run = await videoRun(await pageEngine());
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
  await using _run = await videoRun(await pageEngine());
  expect(
    await failure(() => [paragraph({}, {}), say`A square.`, show`it fades in``25%`(() => {}), show`it holds``25%`]),
  ).toContain("show: the say above already has a move");
});

/** An item tag of a kit: the written text of its template. */
const tag = (strings: TemplateStringsArray, ...values: unknown[]) => tagText("note", strings, ...values);

/** `pronounce` called with any values, as plain JavaScript can. */
const loose = (...args: unknown[]): void => {
  Reflect.apply(pronounce, undefined, args);
};

test("tagText takes only the value of pronounce, and gives the written text", async () => {
  await using _run = await videoRun(await pageEngine());
  const gb = pronounce("GB", { ipa: "ˈɡɪɡəˌbaɪts" });
  expect(tag`The file is 4 ${gb}.`).toBe("The file is 4 GB.");
  expect(tag`${pronounce("Mobject", { ipa: "ˈɛm ˈɒbdʒɛkt" })} and ${gb}`).toBe("Mobject and GB");
  expect(tag`plain`).toBe("plain");
  for (const value of [4, "GB", { written: "GB", reading: { ipa: "ˈɡɪɡəˌbaɪts" } }, null, undefined]) {
    expect(() => tag`a ${value} b`).toThrow(
      "note: write the text as it is; a ${…} can only be pronounce(written, reading)",
    );
  }
  // Without its values, a tag refuses every `${…}`.
  expect(() => tagText("note", Object.assign(["a ", ""], { raw: ["a ", ""] }))).toThrow(
    "note: write the text as it is, with no ${…}",
  );
});

test("pronounce takes one written word and its reading", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(pronounce("sin", { ipa: "ˈsaɪn" })).toMatchObject({ written: "sin", reading: { ipa: "ˈsaɪn" } });
  const problems = [
    [{ ipa: "ˈsaɪn", words: "sine" }, " has no field words"],
    [{ ipa: 4 }, ": its ipa is not a string"],
    [{}, " has no ipa"],
    ["sine", " is not an object"],
    [null, " is not an object"],
  ] as const;
  for (const [reading, problem] of problems) {
    expect(() => loose("sin", reading)).toThrow(`pronounce: the reading of "sin"${problem}`);
  }
  expect(() => loose(4, { ipa: "ˈfɔː" })).toThrow("pronounce: the written word must be a string");
});

test("a say keeps the written text, and its parts have the readings", async () => {
  await using _run = await videoRun(await pageEngine());
  const text = (
    await read(() => [
      paragraph({}, {}),
      say`The file is 4 ${pronounce("GB", { ipa: "ˈɡɪɡəˌbaɪts" })}.`,
      say`No change.`,
    ])
  ).value;
  expect(text?.paragraphs[0]?.says.map((s) => [s.text, s.parts])).toEqual([
    ["The file is 4 GB.", [{ text: "The file is 4 " }, { text: "GB", ipa: "ˈɡɪɡəˌbaɪts" }, { text: "." }]],
    ["No change.", [{ text: "No change." }]],
  ]);
});

test("a lead below 0 or not a number is an error at its paragraph", async () => {
  await using _run = await videoRun(await pageEngine());
  const wrong: [lead: number, message: string][] = [
    [-0.1, "a number of 0 or more"],
    [Number.NaN, "a finite number; got the number NaN"],
    [Number.POSITIVE_INFINITY, "a finite number; got the number Infinity"],
  ];
  for (const [lead, message] of wrong) {
    const first = async () => await failure(() => [paragraph({}, { lead }), say`A square.`, show`it holds``25%`]);
    const text = await first();
    expect(text).toMatch(/^timeline\.test\.ts:\d+: paragraph: lead must be /);
    expect(text.endsWith(message)).toBe(true);
  }
});

test("paragraph with no argument, and with only its notes, is paragraph with the defaults passed explicitly", async () => {
  await using _run = await videoRun(await pageEngine());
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
