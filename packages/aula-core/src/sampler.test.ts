// The sampler of a scene: `using` frees it at the end of the scope, also after an error.
import { expect, test } from "vitest";

import { m } from "./index.ts";
import { renderScene } from "./run.ts";
import { loadSampler, OP, sceneInfo, type FrameCommands, type SceneSampler } from "./sampler.ts";

/** The fill colours (red, green, blue) of `frame`, in order, with each fill's path id. */
function fills(frame: FrameCommands): { id: number; rgb: [number, number, number] }[] {
  const { words, floats } = frame;
  const out: { id: number; rgb: [number, number, number] }[] = [];
  let i = frame.commands;
  while (i < frame.commands + frame.length) {
    const op = words[i];
    if (op === OP.CLEAR) i += 4;
    else if (op === OP.FILL || op === OP.STROKE) {
      out.push({
        id: words[i + 1] ?? 0,
        rgb: [floats[i + 9] ?? 0, floats[i + 10] ?? 0, floats[i + 11] ?? 0],
      });
      i += op === OP.FILL ? 13 : 15;
    } else if (op === OP.PICTURE) i += 9;
    else throw new Error(`unknown op ${String(op)}`);
  }
  return out;
}

test("an error in the scope of a sampler frees the sampler", async () => {
  const run = renderScene((s) => {
    s.play(m.FadeIn(m.Circle({ radius: 1, color: m.RED })), { runTime: 1 });
  });
  const module = await loadSampler();
  let kept: SceneSampler | undefined;
  const sample = (): void => {
    using sampler = module.load(run.scene);
    kept = sampler;
    expect(sampler.frame(0, 0).length).toBeGreaterThan(0);
    throw new Error("the paint stopped");
  };
  expect(sample).toThrow("the paint stopped");
  // The module has no sampler for the handle now: a use of it stops the module (a Rust panic).
  expect(() => kept?.frame(0, 0)).toThrow("unreachable");
});

test("a slide frame draws its text over its picture, its outlines in the frame's geometry (#1262)", async () => {
  const picture = renderScene((s) => {
    s.play(m.FadeIn(m.Circle({ radius: 1, color: "#FF0000" })), { runTime: 1 });
  });
  const text = renderScene((s) => {
    s.add(m.Text("Hello", { color: m.WHITE }));
    s.wait(0.1);
  });
  const module = await loadSampler();
  using pic = module.load(picture.scene);
  using words = module.load(text.scene);
  const last = Math.max(sceneInfo(picture.scene).frames - 1, 0);
  const settled = fills(pic.frameWithoutChrome(last, last));
  const slide = fills(pic.slide(last, last, false, words));
  // The picture alone, then the picture with the white text over it.
  expect(settled.some((fill) => fill.rgb[0] === 1 && fill.rgb[1] === 0 && fill.rgb[2] === 0)).toBe(true);
  expect(slide.some((fill) => fill.rgb[0] === 1 && fill.rgb[1] === 0 && fill.rgb[2] === 0)).toBe(true);
  const white = slide.filter((fill) => fill.rgb[0] === 1 && fill.rgb[1] === 1 && fill.rgb[2] === 1);
  expect(white.length).toBeGreaterThan(0);
  expect(settled.some((fill) => fill.rgb[0] === 1 && fill.rgb[1] === 1 && fill.rgb[2] === 1)).toBe(false);
  // The text's outlines are in this frame's geometry (path id 0), not in its own scene.
  expect(white.every((fill) => fill.id === 0)).toBe(true);
  // Without a text scene, a slide is the frame itself.
  expect(pic.slide(last, last, false, null).length).toBe(pic.frameWithoutChrome(last, last).length);
});
