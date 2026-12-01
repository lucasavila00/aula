import { expect, test } from "vitest";
import {
  defineChapter,
  defineProject,
  m,
  readChapter,
  renderChapter,
  say,
  show,
  type OpenMove,
  type Row,
} from "@beff/aula";
import { v8Frames } from "@beff/aula/run";
import { estimateNarration, narrationScript } from "@beff/aula/text";

import { findings, paragraph, type ParagraphNotes } from "./index.ts";

const theme: m.Theme = {
  background: "#000000",
  heading: "#FFFFFF",
  accent: "#FFFF00",
  docked: "#888888",
  headingSize: 52,
  kickerSize: 20,
  dockedSize: 24,
  numberSize: 16,
};

/** The diagnostics of `check` on a one-chapter project: it reads the chapter, then runs its code
 * on the estimated narration, where the paragraph checks run. Each is
 * `<severity> line <n>: <message>`. `exists` says which paths are files. */
function diagnostics(
  chapter: ReturnType<typeof defineChapter>,
  exists: (path: string) => boolean = () => true,
): string[] {
  const project = defineProject({ title: "A project", theme, chapters: [chapter] });
  const read = readChapter(project, 1);
  if (read.value === undefined) throw new Error("the chapter did not read");
  const narration = estimateNarration(narrationScript(project.title, [read.value])[1] ?? []);
  const host = { frames: v8Frames, name: (file: string) => file, exists };
  const render = renderChapter(project, 1, { narration, lint: true, host });
  return render.diagnostics.map((d) => `${d.severity} line ${String(d.location?.line)}: ${d.message}`);
}

/** A one-paragraph chapter: `first` starts it, then one say and the open move `note` with a
 * function. */
const chapter = (first: Row, line: Row, note: OpenMove) =>
  defineChapter({
    heading: "Two squares",
    metaphor: "a square tiled with unit squares",
    rows: () => [
      first,
      line,
      note((s) => {
        s.play(m.FadeIn(m.Square({ sideLength: 2 })), { runTime: 0.5 });
      }),
    ],
  });

test("each broken rule is a warning", () => {
  const broken = chapter(
    paragraph``({ sources: [] }),
    say`A square with sides of one unit has an area of one.`,
    show`a caption under a dashed square`,
  );
  expect(diagnostics(broken)).toMatchInlineSnapshot(`
    [
      "warning line 62: the paragraph has no mechanism: name the one mechanism that the viewer must understand",
      "warning line 62: the paragraph has no sources (give its sources, or ["recap"])",
      "warning line 62: the video must end with a recap paragraph (sources: ["recap"])",
    ]
  `);
});

test("a recap with sources and a mechanism passes", () => {
  const clean = chapter(
    paragraph`the area grows four times.`({ sources: ["recap"] }),
    say`So the square with sides of two holds four unit squares.`,
    show`the four unit squares hold`,
  );
  expect(diagnostics(clean)).toMatchInlineSnapshot(`[]`);
});

test("a kit adds its own findings", () => {
  const notes: ParagraphNotes = { sources: ["recap"], mechanism: "the area grows." };
  const wrapped = paragraph`the area grows.`(notes, (p, c) => [
    ...findings(p, c, notes),
    ...p.moves
      .filter((move) => !move.note.includes("unit"))
      .map((move) => ({ message: "name the unit", at: move.place })),
  ]);
  expect(diagnostics(chapter(wrapped, say`The square grows.`, show`the square grows`))).toMatchInlineSnapshot(`
    [
      "warning line 92: name the unit",
    ]
  `);
});

/** A one-paragraph recap chapter whose one move runs `move`. */
const onScreen = (move: (s: m.Scene) => void) =>
  defineChapter({
    heading: "Two squares",
    metaphor: "a square tiled with unit squares",
    rows: () => [
      paragraph`the area grows four times.`({ sources: ["recap"] }),
      say`So the square with sides of two holds four unit squares.`,
      show`the square appears with its names`(move),
    ],
  });

test("a text on screen has at most three words and does not repeat the narration", () => {
  const texts = onScreen((s) => {
    s.play(
      m.FadeIn(m.Text("area 4", { fontSize: 24 }).moveTo([-4, 2])),
      m.FadeIn(m.Text("one big square of four", { fontSize: 24 }).moveTo([-4, 0])),
      m.FadeIn(m.Text("holds four unit", { fontSize: 24 }).moveTo([-4, -2])),
      m.FadeIn(m.Code({ codeString: "const side = two * one;" }).moveTo([3, 2])),
      m.FadeIn(m.MathTex("a = s \\cdot s \\text{ for every square}").moveTo([3, -2])),
      { runTime: 0.5 },
    );
  });
  expect(diagnostics(texts)).toMatchInlineSnapshot(`
    [
      "warning line 113: text on screen over 3 words: "one big square of four"; make it shorter",
      "warning line 113: text on screen repeats the narration: "holds four unit"; use other words",
    ]
  `);
});

/** A chapter with a dashed square and the text `label` at `at`. */
const dashed = (label: string, at: m.Point) =>
  onScreen((s) => {
    const square = m.DashedVMobject(m.Square({ sideLength: 2 }));
    s.play(m.Create(square), m.FadeIn(m.Text(label, { fontSize: 24 }).moveTo(at)), { runTime: 0.5 });
  });

test("a dashed shape needs an attribution text near it", () => {
  expect({
    near: diagnostics(dashed("Smith's view", [0, 1.4])),
    far: diagnostics(dashed("Smith's view", [5, 3])),
    other: diagnostics(dashed("side 2", [0, 1.4])),
  }).toMatchInlineSnapshot(`
    {
      "far": [
        "warning line 134: dashed shape with no attribution text near it: put a text that says whose view it is, such as "Smith's view", next to it",
      ],
      "near": [],
      "other": [
        "warning line 134: dashed shape with no attribution text near it: put a text that says whose view it is, such as "Smith's view", next to it",
      ],
    }
  `);
});

/** A dashed square at the right. */
const square = () => m.DashedVMobject(m.Square({ sideLength: 2 }).moveTo([3, 0]));
/** The attribution text "Smith's view" at `at`. */
const label = (at: m.Point) => m.Text("Smith's view", { fontSize: 24 }).moveTo(at);

test("a dashed shape is compared with each attribution text where it is at that instant", () => {
  expect({
    sameTextTwice: diagnostics(
      onScreen((s) => {
        s.play(m.FadeIn(label([-4, 2])), { runTime: 0.5 });
        s.play(m.Create(square()), m.FadeIn(label([3, 1.4])), { runTime: 0.5 });
      }),
    ),
    textMovedNear: diagnostics(
      onScreen((s) => {
        const text = label([-4, 2]);
        s.play(m.FadeIn(text), m.Create(square()), { runTime: 0.5 });
        s.play(text.animate.moveTo([3, 1.4]), { runTime: 0.5 });
      }),
    ),
    bothTextsFar: diagnostics(
      onScreen((s) => {
        s.play(m.FadeIn(label([-4, 2])), { runTime: 0.5 });
        s.play(m.Create(square()), m.FadeIn(label([-4, -2])), { runTime: 0.5 });
      }),
    ),
  }).toMatchInlineSnapshot(`
    {
      "bothTextsFar": [
        "warning line 178: dashed shape with no attribution text near it: put a text that says whose view it is, such as "Smith's view", next to it",
      ],
      "sameTextTwice": [],
      "textMovedNear": [],
    }
  `);
});

test("a path in sources that is not a file is a warning at the paragraph's line; recap and a URL are not paths", () => {
  const files = new Set(["notes/square.md"]);
  const sourced = chapter(
    paragraph`the area grows four times.`({
      sources: ["notes/squares.md", "notes/square.md", "recap", "https://example.com/squares"],
    }),
    say`So the square with sides of two holds four unit squares.`,
    show`the four unit squares hold`,
  );
  expect(diagnostics(sourced, (path) => files.has(path))).toMatchInlineSnapshot(`
    [
      "warning line 195: "notes/squares.md": this path is not a file: correct the path or add the file",
      "warning line 195: the video must end with a recap paragraph (sources: ["recap"])",
    ]
  `);
});

/** `count` short texts in columns of five, from `x`, each at the opacity `opacity`. */
const column = (count: number, x = -5, opacity = 1) =>
  Array.from({ length: count }, (_, i) =>
    m
      .Text(`n${String(i)}`, { fontSize: 20 })
      .moveTo([x + Math.floor(i / 5) * 2, 3 - (i % 5) * 1.2])
      .setOpacity(opacity),
  );

/** Eight texts, then `count` more at `opacity`. */
const eightAnd = (count: number, opacity: number) =>
  onScreen((s) => {
    s.play(...column(8).map((t) => m.FadeIn(t)), { runTime: 0.5 });
    s.play(...column(count, 1, opacity).map((t) => m.FadeIn(t)), { runTime: 0.5 });
  });

test("more than about eight labels on screen at one instant is a warning at the move; a text counts while it is more than half opaque", () => {
  expect({
    eight: diagnostics(onScreen((s) => s.play(...column(8).map((t) => m.FadeIn(t)), { runTime: 0.5 }))),
    nine: diagnostics(onScreen((s) => s.play(...column(9).map((t) => m.FadeIn(t)), { runTime: 0.5 }))),
    nineThenFewer: diagnostics(
      onScreen((s) => {
        const texts = column(9);
        s.play(...texts.map((t) => m.FadeIn(t)), { runTime: 0.5 });
        s.wait(1.5);
        s.play(...texts.slice(0, 3).map((t) => m.FadeOut(t)), { runTime: 0.5 });
      }),
    ),
    fourFaint: diagnostics(eightAnd(4, 0.4)),
    twoOverHalf: diagnostics(eightAnd(2, 0.6)),
  }).toMatchInlineSnapshot(`
    {
      "eight": [],
      "fourFaint": [],
      "nine": [
        "warning line 107: 9 labels on screen (about 8 at most): show fewer labels at one time, or split the picture",
      ],
      "nineThenFewer": [
        "warning line 107: 9 labels on screen (about 8 at most): show fewer labels at one time, or split the picture",
      ],
      "twoOverHalf": [
        "warning line 107: 10 labels on screen (about 8 at most): show fewer labels at one time, or split the picture",
      ],
    }
  `);
});
