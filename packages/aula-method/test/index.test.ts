import { expect, test } from "vitest";
import {
  AulaChapter,
  m,
  paragraph as coreParagraph,
  say,
  show,
  type OpenMove,
  type TimelineItem,
  type NoOptions,
  type Rule,
} from "@beff/aula";
import { checkChapter, readChapter, renderChapter, videoRun } from "@beff/aula/commands";
import { stackFrames, videoText } from "aula-engine";

import { method, paragraph } from "../src/index.ts";
import { rules } from "../src/rules/index.ts";
import { resolvedVideo, textOf } from "@beff/aula/test";
import { estimateNarration, narrationScript, pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

declare module "@beff/aula" {
  interface RuleOptions {
    "kit-name-unit": NoOptions;
  }
}

/** The line of the call to `here`, in this file. */
const here = (): number => stackFrames(tested, new Error("here"))[1]?.line ?? 0;

const theme: m.ThemePart = {
  rules,
  picture: {
    background: "#000000",
    heading: "#FFFFFF",
    accent: "#FFFF00",
    noticeColor: "#888888",
    headingSize: 52,
    kickerSize: 28,
    noticeSize: 28,
  },
};

/** The diagnostics of `check` on a one-chapter project: it runs its moves in order, and the
 * paragraph checks run then. Each is `<severity> line <n>: <message>`. `exists` says which paths
 * are files. */
async function diagnostics(
  chapter: ReturnType<typeof AulaChapter>,
  exists: (path: string) => boolean,
): Promise<string[]> {
  const project = await resolvedVideo({ title: "A project", theme, chapters: [chapter] });
  const host = { frames: (made: Error) => stackFrames(tested, made), name: (file: string) => file, exists };
  const checked = checkChapter(project, 1, { host });
  return checked.diagnostics.map((d) => `${d.severity} line ${String(d.location?.line)}: ${d.message}`);
}

/** A one-paragraph chapter: `first` starts it, then one say and the open move `note` with a
 * function. */
const chapter = (first: TimelineItem, line: TimelineItem, note: OpenMove) =>
  AulaChapter({
    id: "two-squares",
    heading: say`Two squares`,
    metaphor: "a square tiled with unit squares",
    ambientMotion: "off",
    timeline: () => [
      first,
      line,
      note((s) => {
        s.play(m.FadeIn(m.Square({ sideLength: 2 })));
      }),
    ],
  });

test("a paragraph with no mechanism is a warning", async () => {
  await using _run = await videoRun(await pageEngine());
  const paragraphLine = here() + 1;
  const first = paragraph``({ sources: [] });
  const broken = chapter(
    first,
    say`A square with sides of one unit has an area of one.`,
    show`a caption under a dashed square``25%`,
  );
  expect(await diagnostics(broken, () => true)).toEqual([
    `warning line ${String(paragraphLine)}: the paragraph has no mechanism: name the one mechanism that the viewer must understand`,
  ]);
});

test("a paragraph with a mechanism passes", async () => {
  await using _run = await videoRun(await pageEngine());
  const clean = chapter(
    paragraph`the area grows four times.`({ sources: ["a book on squares"] }),
    say`So the square with sides of two holds four unit squares.`,
    show`the four unit squares hold``25%`,
  );
  expect(await diagnostics(clean, () => true)).toMatchInlineSnapshot(`[]`);
});

test("a kit adds its own rule beside the rules of the method", async () => {
  await using _run = await videoRun(await pageEngine());
  const nameTheUnit: Rule = {
    summary: "A move note names the unit.",
    options: {},
    create: () => ({
      paragraph(p, _, report) {
        for (const move of p.moves.filter((each) => !each.note.includes("unit")))
          report({ message: "name the unit", at: move.place });
      },
    }),
  };
  const kitTheme: m.ThemePart = { ...theme, rules: { ...rules, "kit-name-unit": nameTheUnit } };
  const moveLine = here() + 1;
  const move = show`the square grows``25%`;
  const project = await resolvedVideo({
    title: "A project",
    theme: kitTheme,
    chapters: [chapter(paragraph`the area grows.`({ sources: [] }), say`The square grows.`, move)],
  });
  const host = { frames: (made: Error) => stackFrames(tested, made), name: (file: string) => file, exists: () => true };
  const checked = checkChapter(project, 1, { host }).diagnostics;
  expect(checked.map((d) => `${d.severity} ${String(d.code)} line ${String(d.location?.line)}: ${d.message}`)).toEqual([
    `warning kit-name-unit line ${String(moveLine)}: name the unit`,
  ]);
});

/** A one-paragraph chapter whose one move runs `move`. */
const onScreen = (move: (s: m.Scene) => void) =>
  AulaChapter({
    id: "two-squares",
    heading: say`Two squares`,
    metaphor: "a square tiled with unit squares",
    ambientMotion: "off",
    timeline: () => [
      paragraph`the area grows four times.`({ sources: [] }),
      say`So the square with sides of two holds four unit squares.`,
      show`the square appears with its names``25%`(move),
    ],
  });

test("a text on screen may have more than three words", async () => {
  await using _run = await videoRun(await pageEngine());
  const texts = onScreen((s) => {
    s.play(
      m.FadeIn(m.Text("area 4", { fontSize: 28 }).moveTo([-4, 2])),
      m.FadeIn(m.Text("one big square of four", { fontSize: 28 }).moveTo([-4, 0])),
      m.FadeIn(m.Code({ codeString: "const side = two * one;", paragraphConfig: { fontSize: 28 } }).moveTo([3, 2])),
      m.FadeIn(m.MathTex("a = s \\cdot s \\text{ for every square}").moveTo([3, -2])),
    );
  });
  expect(await diagnostics(texts, () => true)).toMatchInlineSnapshot(`[]`);
});

test("a path in sources that is not a file is a warning at the paragraph's line; free text and a URL are not paths", async () => {
  await using _run = await videoRun(await pageEngine());
  const files = new Set(["notes/square.md"]);
  const paragraphLine = here() + 1;
  const first = paragraph`the area grows four times.`({
    sources: ["notes/squares.md", "notes/square.md", "an interview", "https://example.com/squares"],
  });
  const sourced = chapter(
    first,
    say`So the square with sides of two holds four unit squares.`,
    show`the four unit squares hold``25%`,
  );
  expect(await diagnostics(sourced, (path) => files.has(path))).toEqual([
    `warning line ${String(paragraphLine)}: "notes/squares.md": this path is not a file: correct the path or add the file`,
  ]);
});

/** The frame where each move of a one-paragraph chapter starts, drawn on a fixed clock:
 * `first` starts the paragraph, then two says, each with a move. */
async function moveStarts(first: TimelineItem): Promise<number[]> {
  const project = await resolvedVideo({
    title: "A project",
    theme,
    chapters: [
      AulaChapter({
        id: "two-squares",
        heading: say`Two squares`,
        metaphor: "a square tiled with unit squares",
        ambientMotion: "off",
        timeline: () => [
          first,
          say`A square with sides of one unit has an area of one.`,
          show`a square fades in``25%`((s) => {
            s.play(m.FadeIn(m.Square({ sideLength: 2 })));
          }),
          say`Double the side, and the area is four.`,
          show`three more squares fade in``25%`((s) => {
            s.play(m.FadeIn(m.Square({ sideLength: 1 })));
          }),
        ],
      }),
    ],
  });
  const host = { frames: (made: Error) => stackFrames(tested, made), name: (file: string) => file, exists: () => true };
  const text = readChapter(project, 1, { host }).value;
  if (text == null) throw new Error("the chapter did not read");
  const narration = estimateNarration(tested, project, [textOf(project, 0), text], 1);
  const drawn = renderChapter(project, 1, { host, narration }).value;
  if (drawn == null) throw new Error("the chapter did not draw");
  return [...drawn.timeline.moves];
}

test("the method starts each move 0.1 s before its words", async () => {
  await using _run = await videoRun(await pageEngine());
  const core = await moveStarts(coreParagraph({}, {}));
  const methodStarts = await moveStarts(paragraph`a square doubles its area`({ sources: [] }));
  // Each move starts 6 frames (0.1 s at 60 frames a second) before its word. The first word comes
  // 1.5 s after the heading, and the card docks after 1.0 s, so the first move has its lead too.
  expect(methodStarts).toEqual([(core[0] ?? 0) - 6, (core[1] ?? 0) - 6]);
});

test("a paragraph with its own pause has it in place of the pause of the theme", async () => {
  await using _run = await videoRun(await pageEngine());
  const line = say`A square with sides of one unit has an area of one.`;
  const pausing = AulaChapter({
    id: "two-squares",
    heading: say`Two squares`,
    metaphor: "a square tiled with unit squares",
    ambientMotion: "off",
    timeline: () => [
      paragraph`the bank owes more than it holds.`({ sources: [], paragraphPauseSeconds: 5 }),
      line,
      paragraph`a square doubles its area`({ sources: [] }),
      line,
      paragraph`the last one`({ sources: [] }),
      line,
    ],
  });
  const project = await resolvedVideo({
    title: "A project",
    theme: { ...theme, narration: { paragraphPauseSeconds: 3 } },
    chapters: [pausing],
  });
  const host = { frames: (made: Error) => stackFrames(tested, made), name: (file: string) => file, exists: () => true };
  const text = readChapter(project, 1, { host }).value;
  if (text == null) throw new Error("the chapter did not read");
  const cues = narrationScript("en", videoText(project, [textOf(project, 0), text], host))[1] ?? [];
  // The heading, then each paragraph. The last cue of the video has no pause.
  expect(cues.map((cue) => cue.pause)).toEqual([1.5, 5, 3, 0]);
});

/** The first diagnostic of reading a chapter with `timeline` (no errors: undefined). */
const firstDiagnostic = async (timeline: () => TimelineItem[]) => {
  const bad = AulaChapter({
    id: "two-squares",
    heading: say`Two squares`,
    metaphor: "a square tiled with unit squares",
    ambientMotion: "off",
    timeline,
  });
  const project = await resolvedVideo({ title: "A project", theme, chapters: [bad] });
  const host = { frames: (made: Error) => stackFrames(tested, made), name: (file: string) => file, exists: () => true };
  return readChapter(project, 1, { host }).diagnostics[0];
};

test("a bad escape or a line break in the mechanism is the core tag error at its line", async () => {
  await using _run = await videoRun(await pageEngine());
  // A template with an invalid escape: the JS engine gives its cooked part as undefined
  // (Vitest's transform would cook the escape away, so the test builds the strings by hand).
  const badEscape = Object.assign([undefined], { raw: ["the area \\d grows."] });
  const escapeLine = here() + 3;
  const escape = await firstDiagnostic(() => [
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the strings of a template with an invalid escape, as the engine gives them
    paragraph(badEscape as unknown as TemplateStringsArray)({ sources: [] }),
    say`So.`,
  ]);
  expect(escape?.message).toBe("paragraph: the text has an invalid escape");
  expect(escape?.hint).toBe("escape only a backtick, a backslash and ${ with a backslash");
  expect(escape?.location?.line).toBe(escapeLine);
  const brokenLine = here() + 1;
  const broken = await firstDiagnostic(() => [paragraph`one\rtwo`({ sources: [] }), say`So.`]);
  expect(broken?.message).toBe('paragraph: the text has the control character "\\r"');
  expect(broken?.location?.line).toBe(brokenLine);
});

test("method gives the rules of the method and which cards are spoken, and nothing else", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(method).toEqual({ rules, narration: { speakTitle: true, speakHeadings: false } });
  // A project with `export default method` keeps the narrator, the pauses and the look of `m.theme`.
  expect(m.mergeTheme(m.theme, method)).toEqual({
    ...m.theme,
    rules,
    narration: { ...m.theme.narration, speakHeadings: false },
  });
  expect(m.theme.narration).toMatchObject({ narrator: "aula/george", speakTitle: true, speakHeadings: true });
});

test("with the method, the narrator speaks the title and not a heading, and a project can change it", async () => {
  await using _run = await videoRun(await pageEngine());
  const squares = AulaChapter({
    id: "two-squares",
    heading: say`Two squares`,
    metaphor: "a square tiled with unit squares",
    ambientMotion: "off",
    timeline: () => [paragraph`a square doubles its area`({ sources: [] }), say`A square has an area.`],
  });
  const host = { frames: (made: Error) => stackFrames(tested, made), name: (file: string) => file, exists: () => true };
  /** The title, the heading and the paragraph: the text, and the number of words that the narrator speaks. */
  const cards = async (part: m.ThemePart) => {
    const project = await resolvedVideo({ title: "A project", theme: part, chapters: [squares] });
    const text = readChapter(project, 1, { host }).value;
    if (text == null) throw new Error("the chapter did not read");
    const cues = narrationScript("en", videoText(project, [textOf(project, 0), text], host)).flat();
    return cues.map((cue) => [cue.text, cue.words.length]);
  };
  const said = ["A square has an area.", 5];
  expect(await cards(method)).toEqual([["A project.", 2], ["Two squares", 0], said]);
  const changed = m.mergeTheme(method, { narration: { speakTitle: false, speakHeadings: true } });
  expect(await cards(changed)).toEqual([["A project", 0], ["Two squares.", 2], said]);
});

/** A theme part typed as the editor sees it. */
const typed = (part: m.ThemePart): m.ThemePart => part;

test("the rules type each id and option of the method; another id, severity or option is a type error", async () => {
  await using _run = await videoRun(await pageEngine());
  const good = typed({
    rules: {
      "slow-move": ["warn", { factor: 4 }],
      "layout-arrow": ["warn", { margin: 0.05, seenOpacity: 0.1 }],
      "layout-overlap": "error",
      "music-same-bed": "off",
    },
  });
  expect(good).toEqual({
    rules: {
      "slow-move": ["warn", { factor: 4 }],
      "layout-arrow": ["warn", { margin: 0.05, seenOpacity: 0.1 }],
      "layout-overlap": "error",
      "music-same-bed": "off",
    },
  });
  // @ts-expect-error an id the method does not have
  void typed({ rules: { "slow-mov": "off" } });
  // @ts-expect-error a severity that is not "off", "warn" or "error"
  void typed({ rules: { "slow-move": "fatal" } });
  // @ts-expect-error an option that "slow-move" does not have
  void typed({ rules: { "slow-move": ["warn", { speed: 4 }] } });
  // @ts-expect-error an option of the wrong type
  void typed({ rules: { "slow-move": ["warn", { factor: "4" }] } });
  // @ts-expect-error an option of a rule that has no options
  void typed({ rules: { "layout-brief": ["warn", { gap: 1 }] } });
});

/** The export name of the rule `id`: `slow-move` is `slowMove`. */
const exportName = (id: string) => id.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());

test("the index exports each rule of the method by name", async () => {
  await using _run = await videoRun(await pageEngine());
  const index: Record<string, unknown> = await import("../src/index.ts");
  expect(
    Object.entries(rules)
      .filter(([id, rule]) => index[exportName(id)] !== rule)
      .map(([id]) => id),
  ).toEqual([]);
});
