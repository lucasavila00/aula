// A chapter drawn against its first cues (a prefix, as the app's build draws it while
// the chapter is narrated): the runner stops at the first paragraph that is not narrated, the
// picture holds to the narrated end, and a move that started before it runs to its end.
import { defineChapter, defineProject, m, paragraph, readChapter, renderChapter, say, show } from "@beff/aula";
import { type ChapterText, type Narration, narrationScript } from "@beff/aula/text";
import { joinChapter, type Speech } from "@beff/aula-narration";
import { expect, test } from "vitest";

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

/** The moves that ran in the last render: the order pass, then the drawing. */
const moves: string[] = [];

const chapter = defineChapter({
  heading: "A square grows",
  metaphor: "a square",
  rows: () => [
    paragraph(),
    say`First a square appears.`,
    show`a square appears`((s) => {
      moves.push("appears");
      s.play(m.FadeIn(m.Square()));
    }),
    paragraph(),
    say`Then it grows.`,
    // Cue 2 is 0.25 s of speech and a 0.25 s pause: this 2 s move ends 1.5 s after it.
    show`the square grows for 2 s`({ seconds: 2 }, (s) => {
      moves.push("grows");
      s.play(m.FadeIn(m.Circle()));
    }),
    paragraph(),
    say`And a circle comes.`,
    show`a circle comes`((s) => {
      moves.push("comes");
      s.play(m.FadeIn(m.Circle({ radius: 0.5 })));
    }),
  ],
});
const project = defineProject({ title: "Prefix", theme, chapters: [chapter] });

const RATE = 1000;
/** The speech of a text: 1.5 s ("Then it grows." 0.25 s, the last paragraph 3 s, so the whole
 * chapter does not overrun), its words evenly in it. */
const SECONDS: Record<string, number> = { "Then it grows.": 0.25, "And a circle comes.": 3 };
const speech = (text: string): Speech => {
  const seconds = SECONDS[text] ?? 1.5;
  const parts = [...text.matchAll(/\S+/g)];
  const step = seconds / parts.length;
  return {
    samples: new Float32Array(Math.round(seconds * RATE)).fill(0.1),
    sampleRate: RATE,
    words: parts.map((w, i) => ({ text: w[0], char: w.index, start: i * step, end: (i + 1) * step })),
  };
};

const read = readChapter(project, 1);
if (read.value === undefined) throw new Error("the chapter did not read");
const texts: ChapterText[] = [read.value];
const script = narrationScript(project.title, texts);

/** The narration of the first `k` cues of chapter `index`, as the app's build joins them. */
function narrationOf(index: number, k: number): Narration {
  const cues = script[index] ?? [];
  return joinChapter(
    cues,
    cues.slice(0, k).map((c) => speech(c.text)),
  ).narration;
}

/** Draws chapter `index` against its first `k` cues: what ran and what it made. */
function draw(index: number, k: number) {
  moves.length = 0;
  const run = renderChapter(project, index, { narration: narrationOf(index, k) });
  return {
    // The order pass runs the three moves first; then the drawing runs its moves.
    moves: moves.slice(3),
    diagnostics: run.diagnostics.map((d) => `${d.severity}: ${d.message}`),
    frames: run.value?.frames,
    narratedFrames: run.value === undefined ? undefined : Math.round(run.value.chapterSeconds * 15),
  };
}

test("a prefix draws the narrated paragraphs only, up to the narrated end", () => {
  expect([1, 2, 3, 4].map((k) => ({ cues: k, ...draw(1, k) }))).toMatchSnapshot();
});

test("the chapter card fits in the first cue: of the title and of a chapter", () => {
  for (const index of [0, 1]) {
    const run = draw(index, 1);
    expect(run.diagnostics).toEqual([]);
    // The card ends before the pause after the heading ends: no frame after the narrated end.
    expect(run.frames).toBe(run.narratedFrames);
  }
});

test("a move that starts before the narrated end runs to its end", () => {
  const run = draw(1, 3);
  expect(run.moves).toEqual(["appears", "grows"]);
  // The 2 s move starts 0.5 s before the narrated end: it ends about 1.5 s (22 or 23 frames at
  // 15 fps, by the rounding of its start) after it.
  expect((run.frames ?? 0) - (run.narratedFrames ?? 0)).toBeGreaterThanOrEqual(22);
});
