// Manim CE's animations: fades of several mobjects, the options of Indicate, Flash and
// Circumscribe, CE's default run times, and the rateFunc and lagRatio of s.play.
import { expect, test } from "vitest";

import { AulaThumbnail, AulaVideo, m, renderChapter, say, videoRun } from "../src/index.ts";
import { estimateNarration, narrationScript } from "aula-engine";
import { sceneOf } from "./scene.ts";
import { resolvedVideo } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

const theme: m.ThemePart = {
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

/** Runs `move` in a scene outside a chapter (the card), where Manim's run times hold, at 60
 * frames a second, and returns the lines that it logs. */
async function run(move: (s: m.Scene, log: (line: string) => void) => void): Promise<string[]> {
  const lines: string[] = [];
  const card = (s: m.Scene): void => {
    move(s, (line) => lines.push(line));
  };
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "marks",
      music: false,
      title: say`Marks`,
      theme: m.mergeTheme(theme, { picture: { card } }),
      chapters: [],
    }),
  );
  const narration = estimateNarration(tested, narrationScript(tested, project, [])[0] ?? [], "en");
  const drawn = renderChapter(project, 0, { narration });
  expect(drawn.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  return lines;
}

/** The seconds that `s.play(make())` takes. */
function seconds(
  s: m.Scene,
  make: () => m.Animation | m.Animation[],
  opts: { runTime?: number | null | undefined },
): string {
  const start = s.time;
  s.play(make(), opts);
  return (s.time - start).toFixed(2);
}

test("each animation has Manim CE's default run time", async () => {
  await using _opened = await videoRun(await pageEngine());
  const lines = await run((s, log) => {
    const short = m.Text("short");
    const long = m.Text("a sentence of many letters");
    const box = m.Square();
    const row = (name: string, make: () => m.Animation, opts: { runTime?: number | null | undefined }) => {
      log(`${name}: ${seconds(s, make, opts)}`);
    };
    row("Write, 5 glyphs", () => m.Write(short), {});
    row("Write, 22 glyphs", () => m.Write(long), {});
    row("Write, runTime 0.5", () => m.Write(long, { runTime: 0.5 }), {});
    row("Write, s.play runTime 0.5", () => m.Write(long), { runTime: 0.5 });
    row("DrawBorderThenFill", () => m.DrawBorderThenFill(box), {});
    row("Wiggle", () => m.Wiggle(box), {});
    row("Indicate", () => m.Indicate(box), {});
    row("Flash", () => m.Flash(box), {});
    row("Circumscribe", () => m.Circumscribe(box), {});
    row("Circumscribe, fades", () => m.Circumscribe(box, m.Circle, { fadeIn: true, fadeOut: true }), {});
  });
  expect(lines).toMatchInlineSnapshot(`
    [
      "Write, 5 glyphs: 1.00",
      "Write, 22 glyphs: 2.00",
      "Write, runTime 0.5: 0.50",
      "Write, s.play runTime 0.5: 0.50",
      "DrawBorderThenFill: 2.00",
      "Wiggle: 2.00",
      "Indicate: 1.00",
      "Flash: 1.00",
      "Circumscribe: 1.00",
      "Circumscribe, fades: 1.00",
    ]
  `);
});

test("FadeIn and FadeOut take several mobjects, which fade as one group", async () => {
  await using _opened = await videoRun(await pageEngine());
  const lines = await run((s, log) => {
    const a = m.Square().shift(m.LEFT);
    const b = m.Circle().shift(m.RIGHT);
    s.play(m.FadeIn(a, b, { shift: m.UP }));
    log(`after FadeIn: ${String(s.getTopLevelMobjects().length)} on stage, a at ${a.getY().toFixed(2)}`);
    s.play(m.FadeOut(a, b, { scale: 0.5 }));
    log(`after FadeOut: ${String(s.getTopLevelMobjects().length)} on stage, a is ${a.width.toFixed(2)} wide`);
  });
  expect(lines).toMatchInlineSnapshot(`
    [
      "after FadeIn: 1 on stage, a at 0.00",
      "after FadeOut: 0 on stage, a is 2.00 wide",
    ]
  `);
});

/** The fill and stroke opacity of each member of `mob`. */
const opacities = (mob: m.Mobject): [number, number][] =>
  mob.getFamily().map((f) => [f.getFillOpacity(), f.getStrokeOpacity()]);

/** Fades `mob` in half way and to the end, checking that halfway each opacity is half of its end
 * value; returns the end opacities. */
function playFadeIn(mob: m.Mobject): [number, number][] {
  const a = m.FadeIn(mob, { rateFunc: m.linear });
  a.begin();
  a.interpolate(0.5);
  const mid = opacities(mob);
  a.finish();
  expect(mid).toEqual(opacities(mob).map(([fill, stroke]) => [fill / 2, stroke / 2]));
  return opacities(mob);
}

test("FadeIn reveals a mobject built at opacity 0, and ends others at their own opacity", async () => {
  await using _opened = await videoRun(await pageEngine());
  // Built hidden: revealed to full opacity, visible halfway.
  for (const [fill, stroke] of playFadeIn(m.Text("entry").setOpacity(0))) {
    expect(fill).toBe(1);
    expect(stroke).toBe(1);
  }
  // Never hidden: a hollow square (fill 0, stroke 1) stays hollow.
  expect(playFadeIn(m.Square())).toEqual([[0, 1]]);
  // At opacity 0.5: ends at 0.5, as in Manim.
  expect(playFadeIn(m.Square().setOpacity(0.5))).toEqual([[0.5, 0.5]]);
  // The target that createTarget makes (Manim's hook) is the revealed copy, not the hidden mobject.
  const target = m.FadeIn(m.Text("entry").setOpacity(0)).createTarget();
  expect(target?.getFamily().map((f) => f.getFillOpacity())).toEqual([1, 1, 1, 1, 1, 1]);
});

// In a visible composite, FadeIn ends exactly as built: members hidden inside it (a label
// hidden in place, an outline counterpart at opacity 0, a subgroup not drawn) stay hidden.
// This is the balance-sheet shape: fading the sheet in must not draw its hidden labels or
// turn an outline counterpart into an opaque fill over the slab.
test("FadeIn of a visible composite does not reveal its hidden members", async () => {
  await using _opened = await videoRun(await pageEngine());
  const rect = m.Square();
  const phantom = m.Square().setOpacity(0);
  const label = m.Text("l1").setOpacity(0);
  const hiddenMember = m.Square().setOpacity(0);
  const sheet = m.VGroup(rect, phantom, label, m.VGroup(hiddenMember));
  playFadeIn(sheet);
  expect(opacities(rect)).toEqual([[0, 1]]);
  expect(opacities(phantom)).toEqual([[0, 0]]);
  for (const [fill, stroke] of opacities(label)) expect([fill, stroke]).toEqual([0, 0]);
  expect(opacities(hiddenMember)).toEqual([[0, 0]]);
  // The target that createTarget makes is the composite as built, not a revealed copy.
  const target = m.FadeIn(sheet).createTarget();
  expect(target?.getFamily().map((f) => f.getFillOpacity())).toEqual(sheet.getFamily().map((f) => f.getFillOpacity()));
});

// A group built hidden as a whole is revealed whole; a hidden part of a visible group is
// revealed by fading that part in itself, not by fading the group.
test("FadeIn reveals a group built hidden as a whole", async () => {
  await using _opened = await videoRun(await pageEngine());
  const whole = m.VGroup(m.Square(), m.Text("entry")).setOpacity(0);
  for (const [fill, stroke] of playFadeIn(whole)) expect([fill, stroke]).toEqual([1, 1]);
  const part = m.Text("entry").setOpacity(0);
  for (const [fill, stroke] of playFadeIn(part)) expect([fill, stroke]).toEqual([1, 1]);
});

test("Indicate takes scaleFactor and color", async () => {
  await using _opened = await videoRun(await pageEngine());
  const box = m.Square({ sideLength: 1 });
  const indicate = m.Indicate(box, { scaleFactor: 2, color: m.BLACK, rateFunc: m.linear });
  indicate.begin();
  indicate.finish();
  expect([box.width.toFixed(2), box.getStrokeColor()]).toMatchInlineSnapshot(`
    [
      "2.00",
      "#000000",
    ]
  `);
});

test("s.play's rateFunc and lagRatio replace the values of each animation", async () => {
  await using _opened = await videoRun(await pageEngine());
  const lines = await run((s, log) => {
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
      "smooth 0.00",
      "smooth 0.00",
      "smooth 0.00",
      "smooth 0.01",
      "smooth 0.01",
      "smooth 0.01",
      "smooth 0.01",
      "smooth 0.02",
      "smooth 0.02",
      "smooth 0.03",
      "smooth 0.03",
      "smooth 0.04",
      "smooth 0.05",
      "smooth 0.06",
      "smooth 0.07",
      "smooth 0.08",
      "smooth 0.10",
      "smooth 0.11",
      "smooth 0.13",
      "smooth 0.15",
      "smooth 0.18",
      "smooth 0.20",
      "smooth 0.23",
      "smooth 0.27",
      "smooth 0.30",
      "smooth 0.34",
      "smooth 0.38",
      "smooth 0.42",
      "smooth 0.46",
      "smooth 0.50",
      "smooth 0.54",
      "smooth 0.58",
      "smooth 0.62",
      "smooth 0.66",
      "smooth 0.70",
      "smooth 0.73",
      "smooth 0.77",
      "smooth 0.80",
      "smooth 0.82",
      "smooth 0.85",
      "smooth 0.87",
      "smooth 0.89",
      "smooth 0.90",
      "smooth 0.92",
      "smooth 0.93",
      "smooth 0.94",
      "smooth 0.95",
      "smooth 0.96",
      "smooth 0.97",
      "smooth 0.97",
      "smooth 0.98",
      "smooth 0.98",
      "smooth 0.99",
      "smooth 0.99",
      "smooth 0.99",
      "smooth 0.99",
      "smooth 1.00",
      "smooth 1.00",
      "smooth 1.00",
      "smooth 1.00",
      "smooth 1.00",
      "linear 0.00",
      "linear 0.02",
      "linear 0.03",
      "linear 0.05",
      "linear 0.07",
      "linear 0.08",
      "linear 0.10",
      "linear 0.12",
      "linear 0.13",
      "linear 0.15",
      "linear 0.17",
      "linear 0.18",
      "linear 0.20",
      "linear 0.22",
      "linear 0.23",
      "linear 0.25",
      "linear 0.27",
      "linear 0.28",
      "linear 0.30",
      "linear 0.32",
      "linear 0.33",
      "linear 0.35",
      "linear 0.37",
      "linear 0.38",
      "linear 0.40",
      "linear 0.42",
      "linear 0.43",
      "linear 0.45",
      "linear 0.47",
      "linear 0.48",
      "linear 0.50",
      "linear 0.52",
      "linear 0.53",
      "linear 0.55",
      "linear 0.57",
      "linear 0.58",
      "linear 0.60",
      "linear 0.62",
      "linear 0.63",
      "linear 0.65",
      "linear 0.67",
      "linear 0.68",
      "linear 0.70",
      "linear 0.72",
      "linear 0.73",
      "linear 0.75",
      "linear 0.77",
      "linear 0.78",
      "linear 0.80",
      "linear 0.82",
      "linear 0.83",
      "linear 0.85",
      "linear 0.87",
      "linear 0.88",
      "linear 0.90",
      "linear 0.92",
      "linear 0.93",
      "linear 0.95",
      "linear 0.97",
      "linear 0.98",
      "linear 1.00",
      "linear 1.00",
      "first 0.00",
      "second 0.00",
      "first 0.00",
      "second 0.00",
      "first 0.01",
      "second 0.00",
      "first 0.01",
      "second 0.00",
      "first 0.02",
      "second 0.00",
      "first 0.03",
      "second 0.00",
      "first 0.04",
      "second 0.00",
      "first 0.06",
      "second 0.00",
      "first 0.08",
      "second 0.00",
      "first 0.11",
      "second 0.00",
      "first 0.15",
      "second 0.00",
      "first 0.20",
      "second 0.00",
      "first 0.27",
      "second 0.00",
      "first 0.34",
      "second 0.00",
      "first 0.42",
      "second 0.00",
      "first 0.50",
      "second 0.00",
      "first 0.58",
      "second 0.00",
      "first 0.66",
      "second 0.00",
      "first 0.73",
      "second 0.00",
      "first 0.80",
      "second 0.00",
      "first 0.85",
      "second 0.00",
      "first 0.89",
      "second 0.00",
      "first 0.92",
      "second 0.00",
      "first 0.94",
      "second 0.00",
      "first 0.96",
      "second 0.00",
      "first 0.97",
      "second 0.00",
      "first 0.98",
      "second 0.00",
      "first 0.99",
      "second 0.00",
      "first 0.99",
      "second 0.00",
      "first 1.00",
      "second 0.00",
      "first 1.00",
      "second 0.00",
      "first 1.00",
      "second 0.00",
      "first 1.00",
      "second 0.01",
      "first 1.00",
      "second 0.01",
      "first 1.00",
      "second 0.02",
      "first 1.00",
      "second 0.03",
      "first 1.00",
      "second 0.04",
      "first 1.00",
      "second 0.06",
      "first 1.00",
      "second 0.08",
      "first 1.00",
      "second 0.11",
      "first 1.00",
      "second 0.15",
      "first 1.00",
      "second 0.20",
      "first 1.00",
      "second 0.27",
      "first 1.00",
      "second 0.34",
      "first 1.00",
      "second 0.42",
      "first 1.00",
      "second 0.50",
      "first 1.00",
      "second 0.58",
      "first 1.00",
      "second 0.66",
      "first 1.00",
      "second 0.73",
      "first 1.00",
      "second 0.80",
      "first 1.00",
      "second 0.85",
      "first 1.00",
      "second 0.89",
      "first 1.00",
      "second 0.92",
      "first 1.00",
      "second 0.94",
      "first 1.00",
      "second 0.96",
      "first 1.00",
      "second 0.97",
      "first 1.00",
      "second 0.98",
      "first 1.00",
      "second 0.99",
      "first 1.00",
      "second 0.99",
      "first 1.00",
      "second 1.00",
      "first 1.00",
      "second 1.00",
      "first 1.00",
      "second 1.00",
    ]
  `);
});

test("the scene stores no frame of a Transform between an open and a closed shape", async () => {
  await using _opened = await videoRun(await pageEngine());
  const { kinds, error } = await sceneOf((s) => {
    const line = m.Line([-3, 0], [3, 0]);
    s.add(line);
    s.play(m.Transform(line, m.Circle({ fillOpacity: 0.5 })));
    s.play(m.ReplacementTransform(line, m.Arc({ angle: 2 })));
  });
  expect(kinds.toSorted()).toEqual(["HOLD", "MORPH"]);
  expect(error).toBeLessThan(0.012);
});

test("the scene stores no frame of a MoveAlongPath, also when its path changes its colour", async () => {
  await using _opened = await videoRun(await pageEngine());
  const { kinds, error } = await sceneOf((s) => {
    const dot = m.Dot();
    const loop = m.Circle({ radius: 1 });
    const label = m.VGroup(m.Square(), m.Circle({ radius: 0.2 }));
    s.add(dot, loop, label);
    s.play(m.MoveAlongPath(dot, loop), loop.animate.setColor(m.BLUE));
    s.play(m.MoveAlongPath(label, m.Arc({ radius: 2, angle: 3 }), { reverseRateFunction: true }));
  });
  expect(kinds.toSorted()).toEqual(["ALONG", "HOLD", "TRANSFORM"]);
  expect(error).toBeLessThan(0.01);
});

test("a MoveAlongPath follows a path that moves in the same play", async () => {
  await using _opened = await videoRun(await pageEngine());
  const { error } = await sceneOf((s) => {
    const dot = m.Dot();
    const loop = m.Circle({ radius: 1 });
    const pair = m.VGroup(m.Square(), m.Circle({ radius: 0.5 }));
    s.add(dot, loop, pair);
    s.play(m.MoveAlongPath(dot, loop), loop.animate.shift([2, 0]));
    s.play(m.AnimationGroup(loop.animate.shift([-2, 0]), m.MoveAlongPath(dot, loop)));
    // The path is a part of the object that moves.
    s.play(m.MoveAlongPath(pair, pair.submobjects[1] ?? loop));
  });
  expect(error).toBeLessThan(0.01);
});

test("the scene stores no frame of a Rotating, which turns about the place of the object when it begins", async () => {
  await using _opened = await videoRun(await pageEngine());
  const { kinds, error } = await sceneOf((s) => {
    const group = m.VGroup(m.Square(), m.Circle({ radius: 0.3, fillOpacity: 0.5 }).shift([2, 0]));
    s.add(group);
    s.play(m.Succession(group.animate.shift([1, 0]), m.Rotating(group, { aboutEdge: m.UR, runTime: 1 })));
    s.play(m.Rotating(group, { aboutPoint: [1, 2], angle: -2, runTime: 1, rateFunc: m.smooth }));
    expect(group.getCenter()[0]).not.toBeCloseTo(0);
  });
  expect(kinds.toSorted()).toEqual(["HOLD", "TRANSFORM"]);
  expect(error).toBeLessThan(0.01);
});
