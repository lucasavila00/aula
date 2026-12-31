// The light and the focus of the camera (`s.camera.light`, `s.camera.autoFocus`): what the picture of each frame has of it, and that the
// scene has it as the plays drew it. A unit is 60 pixels of the frame, which is 854 pixels wide.
import { pageEngine } from "aula-engine/test";
import { expect, test } from "vitest";

import { m } from "../src/index.ts";
import { videoRun } from "../src/commands.ts";
import { KEY_ERROR, sceneOf } from "./scene.ts";

const box = (x: number) => m.Square({ sideLength: 2 }).setFill(m.RED, { opacity: 1 }).moveTo([x, 0]);
const middle = (x: number) => 427 + 60 * x;

/** The light of each second of `move`, and at the end of it. */
async function lightsOf(move: (s: m.Scene) => void) {
  await using _run = await videoRun(await pageEngine());
  const { lights, error } = await sceneOf((s) => {
    move(s);
    s.wait(0.5);
  });
  expect(error).toBeLessThan(KEY_ERROR);
  return lights;
}

test("autoLight lights the shape of the parts and follows them, and the light fades from one to the next", async () => {
  const lights = await lightsOf((s) => {
    const [left, right] = [box(-4), box(3)];
    s.add(left, right);
    s.play(s.camera.autoLight(left), { runTime: 1 });
    s.play(s.camera.autoLight([right]), { runTime: 1, rateFunc: m.linear });
    s.play(right.animate.shift([1, 0]), s.camera.frame.animate.scale(0.5).moveTo([4, 0]), { runTime: 1 });
    s.play(m.Restore(s.camera.light), { runTime: 1 });
  });
  expect(lights[0]?.strength).toBeCloseTo(0, 2);
  const on = lights[59];
  expect(on?.areas).toHaveLength(1);
  expect(on?.areas[0]?.x).toBeCloseTo(middle(-4), 0);
  // The square with its line, and 0.1 more on each side.
  expect(on?.areas[0]?.width).toBeCloseTo(60 * 2.24, 0);
  expect(on?.areas[0]?.softEdge).toBeCloseTo(60 * 0.17, 1);
  // Between the two parts, the picture outside them stays as dark.
  const between = lights[90];
  expect(between?.strength).toBeCloseTo(on?.strength ?? 0, 2);
  expect(between?.areas.map((area) => Math.round(area.share * 10) / 10)).toEqual([0.5, 0.5]);
  // The part and the camera move, and the part is in the middle of the screen.
  expect(lights[179]?.areas).toHaveLength(1);
  expect(lights[179]?.areas[0]?.x).toBeCloseTo(middle(0), 0);
  expect(lights[179]?.areas[0]?.width).toBeCloseTo(120 * 2.24, 0);
  expect(lights.at(-1)?.ops).not.toContain("LIGHT");
});

test("the light changes the world, and not the zoomed display or a thing on the screen", async () => {
  const lights = await lightsOf((s) => {
    const part = box(-4);
    s.add(part);
    s.addFixedInFrameMobjects(m.Dot());
    s.zoomedCamera.frame.moveTo(part);
    s.activateZooming();
    s.camera.light.set({ area: m.Outline(part, { buff: 0.1 }) });
    s.wait(0.2);
  });
  const ops = lights.at(-1)?.ops ?? [];
  expect(ops.filter((op) => op === "LIGHT")).toHaveLength(1);
  expect(ops.indexOf("FILL")).toBeLessThan(ops.indexOf("AREA"));
  expect(ops.indexOf("LIGHT")).toBe(ops.indexOf("AREA") + 1);
  expect(ops.indexOf("CLIP")).toBeGreaterThan(ops.indexOf("LIGHT"));
  expect(ops.lastIndexOf("FILL")).toBeGreaterThan(ops.indexOf("UNCLIP"));
});

test("set and animate.set change what they name, and a chain is one animation", async () => {
  const lights = await lightsOf((s) => {
    const spot = m.Circle({ radius: 1 }).moveTo([-2, 0]);
    const { light } = s.camera;
    expect(light.set({ strength: 0.5 })).toBe(light);
    light.set({ area: spot }).set({ softEdge: 1 });
    // The light goes back to what it was.
    s.play(light.animate({ rateFunc: m.thereAndBack, runTime: 1 }).set({ strength: 1 }).set({ softEdge: 2 }));
    // An area that is not on the scene moves, and the light with it.
    s.play(spot.animate.shift([4, 0]), { runTime: 1 });
  });
  const seen = [0, 30, 60, 120].map((k) => {
    const [area] = lights[k]?.areas ?? [];
    return [lights[k]?.strength ?? 0, area?.softEdge ?? 0, area?.x ?? 0].map((n) => Math.round(n * 100) / 100);
  });
  const [start, half, back, moved] = seen;
  expect(half?.[0]).toBeCloseTo(2 * (start?.[0] ?? 0), 1);
  expect((start?.[1] ?? 0) / 60).toBeCloseTo(1, 1);
  expect((half?.[1] ?? 0) / 60).toBeCloseTo(2, 1);
  // The frame has not its exact end.
  back?.forEach((n, i) => expect(Math.abs(n - (start?.[i] ?? 0))).toBeLessThan(0.5));
  expect(moved?.[2]).toBeCloseTo(middle(2), 0);
});

test("the focus has its own area and blur, and the light is over it", async () => {
  const lights = await lightsOf((s) => {
    const [left, right] = [box(-4), box(3)];
    s.add(left, right);
    s.play(s.camera.autoFocus(left), { runTime: 1 });
    s.play(s.camera.focus.animate.set({ blur: 1 }), { runTime: 1 });
    s.camera.light.set({ area: right });
    s.play(m.Restore(s.camera.focus), { runTime: 1 });
  });
  expect(lights[0]?.blur).toBeCloseTo(0, 0);
  expect(lights[59]?.areas).toHaveLength(1);
  expect(lights[59]?.areas[0]?.x).toBeCloseTo(middle(-4), 0);
  expect(lights[59]?.ops).not.toContain("LIGHT");
  // The blur is 0.35 of the strongest one at the start of a chapter.
  expect(lights[59]?.blur).toBeCloseTo((lights[119]?.blur ?? 0) * 0.35, 1);
  const both = lights[121]?.ops.filter((op) => ["AREA", "FOCUS", "LIGHT"].includes(op));
  expect(both).toEqual(["AREA", "FOCUS", "AREA", "LIGHT"]);
  expect(lights[121]?.areas.map((area) => Math.round(area.x))).toEqual([middle(-4), middle(3)]);
  expect(lights.at(-1)?.ops).not.toContain("FOCUS");
  expect(lights.at(-1)?.ops).toContain("LIGHT");
});

test("the focus comes on in 1.5 seconds, and the runTime of the play replaces it", async () => {
  const lights = await lightsOf((s) => {
    const part = box(0);
    s.add(part);
    s.play(s.camera.autoFocus(part));
    s.play(m.Restore(s.camera.focus), { runTime: 0.5 });
    s.wait(0.2);
  });
  const full = lights[89]?.blur ?? 0;
  expect(full).toBeGreaterThan(1.5);
  expect(lights[44]?.blur).toBeCloseTo(full / 2, 0);
  expect(lights[104]?.blur).toBeCloseTo(full / 2, 0);
  expect(lights[120]?.ops).not.toContain("FOCUS");
});

test("the focus changes with easeInOutSine, the light with smooth, and a rateFunc of the play wins", async () => {
  const lights = await lightsOf((s) => {
    const part = box(0);
    s.add(part);
    s.play(s.camera.autoFocus(part), { runTime: 1 });
    s.play(s.camera.focus.animate.set({ blur: 0.7 }), { runTime: 1 });
    s.play(m.Restore(s.camera.focus), { runTime: 1 });
    s.play(s.camera.autoFocus(part), { runTime: 1, rateFunc: m.linear });
    s.play(s.camera.autoLight(part), { runTime: 1 });
  });
  const blur = (k: number) => lights[k]?.blur ?? 0;
  const full = blur(59);
  // A quarter of the way: easeInOutSine is at 0.146, linear at 0.25.
  const soft = (1 - Math.cos(Math.PI / 4)) / 2;
  expect(blur(14) / full).toBeCloseTo(soft, 1);
  expect((blur(74) - full) / full).toBeCloseTo(soft, 1);
  expect(1 - blur(134) / blur(119)).toBeCloseTo(soft, 1);
  expect(blur(194) / full).toBeCloseTo(0.25, 1);
  // `smooth` is at 0.07.
  expect((lights[254]?.strength ?? 0) / (lights[299]?.strength ?? 1)).toBeCloseTo(0.07, 1);
});

test.each(["light", "focus"] as const)(
  "a %s on a line of code that goes away in another size keeps one outline in the scene",
  async (effect) => {
    await using _run = await videoRun(await pageEngine());
    const { lights, bytes } = await sceneOf((s) => {
      const code = m.Code({ codeString: "const moon = Circle();\nplay(moon, path);", language: "typescript" });
      const [line] = code.codeLines.submobjects;
      const moon = m.Circle({ radius: 0.2 }).shift([5, 2]);
      if (line == null) throw new Error("the code has no line");
      s.add(code, moon);
      const parts = [line, moon];
      s.play(effect === "light" ? s.camera.autoLight(parts) : s.camera.autoFocus(parts), { runTime: 0.2 });
      // One curve for the two: with two curves, the scene keeps a key shape for most steps of the play.
      s.play(m.Restore(s.camera[effect]), code.animate.scale(0.1).moveTo([-4, 1]), {
        runTime: 0.4,
        rateFunc: m.smooth,
      });
    });
    const width = (k: number) => lights[k]?.areas[0]?.width ?? 0;
    // The code goes away from the moon, and the effect is on the two.
    expect(width(24)).toBeGreaterThan(width(12));
    expect(bytes).toBeLessThan(200_000);
  },
);

test("fadeAll ends the light and the focus", async () => {
  const lights = await lightsOf((s) => {
    const part = box(0);
    s.add(part);
    s.camera.light.set({ area: part });
    s.camera.focus.set({ area: part });
    s.wait(0.2);
    s.fadeAll();
  });
  expect(lights[0]?.ops).toContain("LIGHT");
  expect(lights[0]?.ops).toContain("FOCUS");
  expect(lights.at(-1)?.ops).not.toContain("FOCUS");
  expect(lights.at(-1)?.ops).not.toContain("LIGHT");
});

test("the outline of some parts is one shape, and autoLight of nothing is an error", async () => {
  await using _run = await videoRun(await pageEngine());
  await sceneOf((s) => {
    const outline = m.Outline(box(-1), box(0.5), { buff: 0.5 });
    expect(outline.width).toBeCloseTo(3.5 + 2 * 0.52, 1);
    s.add(outline);
  });
  await expect(sceneOf((s) => s.play(s.camera.autoLight([])))).rejects.toThrow("s.camera.autoLight");
  await expect(sceneOf((s) => s.play(s.camera.autoFocus([])))).rejects.toThrow("s.camera.autoFocus");
});
