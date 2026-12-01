// Manim CE's animations: fades of several mobjects, the options of Indicate, Flash and
// Circumscribe, CE's default run times, and the rateFunc and lagRatio of s.play.
import { expect, test } from "vitest";

import { defineChapter, defineProject, m, readChapter, renderChapter, say, show, paragraph } from "./index.ts";
import { estimateNarration, narrationScript } from "./text.ts";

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

/** Runs `move` in a chapter at 15 frames a second and returns the lines that it logs. */
function run(move: (s: m.Scene, log: (line: string) => void) => void): string[] {
  const lines: string[] = [];
  const chapter = defineChapter({
    heading: "Marks",
    metaphor: "a mark",
    rows: () => [
      paragraph(),
      say`A mark flashes, and a frame goes around it, and then the mark wiggles and fades away from the frame of the picture. Then the words are written again, one letter at a time, and the box is drawn and filled, and the box rocks from side to side, and the box grows and goes back, and lines flash around it, and a frame goes around it two more times before the end of the picture.`,
      show`the marks play`((s) => {
        move(s, (line) => lines.push(line));
      }),
    ],
  });
  const project = defineProject({ title: "Marks", theme, chapters: [chapter] });
  const read = readChapter(project, 1);
  if (read.value === undefined) throw new Error("the chapter did not read");
  const narration = estimateNarration(narrationScript(project.title, [read.value])[1] ?? []);
  const drawn = renderChapter(project, 1, { narration });
  expect(drawn.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  return lines;
}

/** The seconds that `s.play(make())` takes. */
function seconds(s: m.Scene, make: () => m.Animation | m.Animation[], opts: { runTime?: number } = {}): string {
  const start = s.time;
  s.play(make(), opts);
  return (s.time - start).toFixed(2);
}

test("each animation has Manim CE's default run time", () => {
  const lines = run((s, log) => {
    const short = m.Text("short");
    const long = m.Text("a sentence of many letters");
    const box = m.Square();
    const row = (name: string, make: () => m.Animation, opts: { runTime?: number } = {}) => {
      log(`${name}: ${seconds(s, make, opts)}`);
    };
    row("Write, 5 glyphs", () => m.Write(short));
    row("Write, 22 glyphs", () => m.Write(long));
    row("Write, runTime 0.5", () => m.Write(long, { runTime: 0.5 }));
    row("Write, s.play runTime 0.5", () => m.Write(long), { runTime: 0.5 });
    row("DrawBorderThenFill", () => m.DrawBorderThenFill(box));
    row("Wiggle", () => m.Wiggle(box));
    row("Indicate", () => m.Indicate(box));
    row("Flash", () => m.Flash(box));
    row("Circumscribe", () => m.Circumscribe(box));
    row("Circumscribe, fades", () => m.Circumscribe(box, m.Circle, { fadeIn: true, fadeOut: true }));
  });
  expect(lines).toMatchInlineSnapshot(`
    [
      "Write, 5 glyphs: 1.00",
      "Write, 22 glyphs: 2.00",
      "Write, runTime 0.5: 0.53",
      "Write, s.play runTime 0.5: 0.53",
      "DrawBorderThenFill: 2.00",
      "Wiggle: 2.00",
      "Indicate: 1.00",
      "Flash: 1.00",
      "Circumscribe: 1.00",
      "Circumscribe, fades: 1.00",
    ]
  `);
});

test("FadeIn and FadeOut take several mobjects, which fade as one group", () => {
  const lines = run((s, log) => {
    const a = m.Square().shift(m.LEFT);
    const b = m.Circle().shift(m.RIGHT);
    s.play(m.FadeIn(a, b, { shift: m.UP }));
    log(`after FadeIn: ${String(s.canvas().submobjects.length)} on stage, a at ${a.getY().toFixed(2)}`);
    s.play(m.FadeOut(a, b, { scale: 0.5 }));
    log(`after FadeOut: ${String(s.canvas().submobjects.length)} on stage, a is ${a.width.toFixed(2)} wide`);
  });
  expect(lines).toMatchInlineSnapshot(`
    [
      "after FadeIn: 1 on stage, a at 0.00",
      "after FadeOut: 0 on stage, a is 2.00 wide",
    ]
  `);
});

test("Indicate takes scaleFactor and color", () => {
  const box = m.Square({ sideLength: 1 });
  m.settle(m.Indicate(box, { scaleFactor: 2, color: m.BLACK, rateFunc: m.linear }));
  expect([box.width.toFixed(2), box.getStrokeColor()]).toMatchInlineSnapshot(`
    [
      "2.00",
      "#000000",
    ]
  `);
});

test("s.play's rateFunc and lagRatio replace the values of each animation", () => {
  const lines = run((s, log) => {
    const probe = (name: string) =>
      m.UpdateFromAlphaFunc(m.Dot(), (_, alpha) => {
        log(`${name} ${alpha.toFixed(2)}`);
      });
    s.play(probe("smooth"));
    s.play(probe("linear"), { rateFunc: m.linear });
    // A lagRatio of 1 on the play makes the LaggedStart play its parts one after another.
    s.play(m.LaggedStart(probe("first"), probe("second"), { rateFunc: m.linear }), { lagRatio: 1, runTime: 1 });
  });
  expect(lines).toMatchInlineSnapshot(`
    [
      "smooth 0.00",
      "smooth 0.01",
      "smooth 0.02",
      "smooth 0.04",
      "smooth 0.08",
      "smooth 0.15",
      "smooth 0.27",
      "smooth 0.42",
      "smooth 0.58",
      "smooth 0.73",
      "smooth 0.85",
      "smooth 0.92",
      "smooth 0.96",
      "smooth 0.98",
      "smooth 0.99",
      "smooth 1.00",
      "smooth 1.00",
      "linear 0.00",
      "linear 0.07",
      "linear 0.13",
      "linear 0.20",
      "linear 0.27",
      "linear 0.33",
      "linear 0.40",
      "linear 0.47",
      "linear 0.53",
      "linear 0.60",
      "linear 0.67",
      "linear 0.73",
      "linear 0.80",
      "linear 0.87",
      "linear 0.93",
      "linear 1.00",
      "linear 1.00",
      "first 0.00",
      "second 0.00",
      "first 0.02",
      "second 0.00",
      "first 0.08",
      "second 0.00",
      "first 0.27",
      "second 0.00",
      "first 0.58",
      "second 0.00",
      "first 0.85",
      "second 0.00",
      "first 0.96",
      "second 0.00",
      "first 0.99",
      "second 0.00",
      "first 1.00",
      "second 0.01",
      "first 1.00",
      "second 0.04",
      "first 1.00",
      "second 0.15",
      "first 1.00",
      "second 0.42",
      "first 1.00",
      "second 0.73",
      "first 1.00",
      "second 0.92",
      "first 1.00",
      "second 0.98",
      "first 1.00",
      "second 1.00",
      "first 1.00",
      "second 1.00",
    ]
  `);
});
