// The camera of a chapter (`s.camera`), and `s.zoomedCamera` with `s.zoomedDisplay`: the scene shows each move
// of their frames as the plays drew it, and the checks read where the camera is.
import { pageEngine } from "aula-engine/test";
import { expect, test } from "vitest";

import {
  AulaChapter,
  AulaThumbnail,
  AulaVideo,
  checkChapter,
  m,
  paragraph,
  say,
  show,
  videoRun,
} from "../src/index.ts";
import type { Rule } from "../src/rules.ts";
import { KEY_ERROR, sceneOf } from "./scene.ts";
import { lazy, resolvedVideo } from "./test-inputs.ts";

/** What `aula check` finds in a chapter whose moves are `moves`: the codes and the hints of the errors, and after
 * each play the centre and the width of what the camera shows, and the widths of the regions, to 0.001. */
async function checked(...moves: ((s: m.Scene) => void)[]) {
  const views: [number, number, number][] = [];
  const regions: number[][] = [];
  const seen: Rule = {
    summary: "Where the camera is.",
    options: {},
    create: () => ({
      play(stage) {
        const { low, high } = stage.camera.frame;
        const view = [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, high[0] - low[0]] as const;
        const [x, y, width] = view.map((v) => Math.round(v * 1000) / 1000 + 0);
        views.push([x ?? 0, y ?? 0, width ?? 0]);
        regions.push(stage.regions.map(({ box }) => Math.round((box.high[0] - box.low[0]) * 1000) / 1000));
      },
    }),
  };
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "camera",
      music: false,
      title: say`Camera`,
      theme: { picture: { card: () => undefined }, rules: { seen } },
      chapters: [
        lazy(
          AulaChapter({
            id: "camera",
            heading: say`Camera`,
            metaphor: "a map",
            ambientMotion: "off",
            timeline: () => [
              paragraph({}, {}),
              ...moves.flatMap((move) => [say`The camera moves.`, show`the camera moves``50%`(move)]),
            ],
          }),
        ),
      ],
    }),
  );
  const { diagnostics } = checkChapter(project, 1, {});
  const errors = diagnostics.filter((d) => d.severity === "error").map((d) => [d.code, d.hint]);
  return { views, regions, errors };
}

test("each way to move the camera frame is on the screen as the plays drew it", async () => {
  await using _run = await videoRun(await pageEngine());
  const ways: ((s: m.Scene, dot: m.Mobject) => void)[] = [
    (s, dot) => {
      s.play(s.camera.autoZoom(dot, { margin: 3 }));
      s.play(s.camera.frame.animate({ rateFunc: m.rushInto }).shift([-2, 0]));
      s.play(m.Restore(s.camera.frame));
    },
    // The scene has the straight moves only: it keeps the keys of the other ones.
    (s, dot) => {
      s.camera.frame.scale(0.5);
      s.play(s.camera.frame.animate({ pathArc: m.PI / 2 }).moveTo(dot));
    },
    (s, dot) => {
      s.play(m.Succession(s.camera.autoZoom([dot], { margin: 4 }), dot.animate.shift([1, 0])));
      s.play(m.AnimationGroup(m.Restore(s.camera.frame), dot.animate.shift([-4, 0]), { lagRatio: 0.5 }));
    },
    (s, dot) => {
      s.camera.frame.scale(0.4).addUpdater((frame) => frame.moveTo(dot));
      s.play(dot.animate.shift([-5, -2]));
      s.camera.frame.clearUpdaters();
      s.play(m.Restore(s.camera.frame), dot.animate.shift([1, 0]));
    },
  ];
  for (const way of ways) {
    const { error } = await sceneOf((s) => {
      const dot = m.Dot([3, 1], { radius: 0.4 });
      s.add(dot, m.Square());
      s.wait(0.2);
      way(s, dot);
      s.wait(0.2);
    });
    expect(error).toBeLessThan(KEY_ERROR);
  }
});

const wide = () => m.Rectangle({ width: 4, height: 1 }).moveTo([3, 1]);
const high = () => m.Rectangle({ width: 1, height: 2 }).moveTo([-5, 2]);

test("autoZoom shows all of the objects, and the camera is the same one in each move", async () => {
  await using _run = await videoRun(await pageEngine());
  const full = [0, 0, 14.222];
  const { views, errors } = await checked(
    (s) => {
      s.play(s.camera.autoZoom(wide()));
      s.play(s.camera.autoZoom([high()], { margin: 1 }));
    },
    (s) => {
      // The second object is outside of what the camera shows.
      s.play(s.camera.autoZoom([high(), wide()], { onlyMobjectsInFrame: true }));
      s.camera.autoZoom([high(), wide()], { animate: false });
      s.play(m.FadeIn(m.Dot()));
      s.clear();
      s.play(m.FadeIn(m.Dot()));
      s.play(m.Restore(s.camera.frame));
    },
  );
  expect(errors).toEqual([]);
  expect(views).toEqual([[3, 1, 4], [-5, 2, 5.333], [-5, 2, 3.556], [-0.25, 1.75, 10.5], [-0.25, 1.75, 10.5], full]);
});

// @ts-expect-error the camera frame has no `stretch`.
const stretched = (s: m.Scene) => s.play(s.camera.frame.animate.stretch(2, 0));
// @ts-expect-error the camera frame has no `add`.
const added = (s: m.Scene) => void s.camera.frame.add(m.Dot());

test("the errors of the camera say what to call", async () => {
  await using _run = await videoRun(await pageEngine());
  const shape = ["camera-frame-shape", "use moveTo, scale or set({ width })"];
  const child = ["camera-frame-child", "use s.addFixedInFrameMobjects"];
  const size = ["bad-argument", "give the objects that the camera must show, and a margin of 0 or more"];
  expect((await checked(stretched)).errors).toEqual([shape]);
  expect((await checked(added)).errors).toEqual([child]);
  expect((await checked((s) => s.play(s.camera.autoZoom([])))).errors).toEqual([size]);
});

test("the camera frame is only set: a read is a type error", async () => {
  await using _run = await videoRun(await pageEngine());
  const { errors } = await checked((s) => {
    const { frame } = s.camera;
    // @ts-expect-error a read of the width: `scale(0.5)` replaces `frame.width / 2`.
    expect(frame.width).toBeDefined();
    // @ts-expect-error a read of the centre.
    expect(frame.getCenter()).toBeDefined();
    // @ts-expect-error a copy is an object that can be read.
    expect(frame.copy()).toBeDefined();
    // @ts-expect-error `nextTo` reads the frame.
    const label = m.Dot().nextTo(frame, m.UP);
    // @ts-expect-error `moveTo` reads the frame.
    label.moveTo(frame);
    s.play(m.FadeIn(label));
    // @ts-expect-error the frame of an updater is the same.
    frame.addUpdater((f) => f.moveTo(f.getCenter()));
  });
  expect(errors).toEqual([]);
});

test("the zoomed display shows each move of the small frame and of itself as the plays drew it", async () => {
  await using _run = await videoRun(await pageEngine());
  const ways: ((s: m.Scene, dot: m.Mobject) => void)[] = [
    (s) => {
      s.activateZooming({ animate: true });
      s.play(s.zoomedCamera.frame.animate.moveTo([1, 0.5]).stretchToFitWidth(1), s.camera.frame.animate.scale(0.8));
      s.play(m.FadeOut(s.zoomedDisplay, s.zoomedCamera.frame));
    },
    // The scene has the box of the small frame, also when it turns or follows an object.
    (s, dot) => {
      const { frame } = s.zoomedCamera;
      s.activateZooming();
      s.play(m.Rotate(frame, m.PI / 4), s.zoomedDisplay.animate.rotate(m.PI / 8).shift([-2, -1]));
      frame.addUpdater((f) => f.moveTo(dot));
      s.play(dot.animate.shift([-3, 0]));
      s.play(m.Create(s.zoomedDisplay));
      s.play(s.getZoomInAnimation({ pathArc: m.PI / 2, runTime: 0.5 }));
    },
  ];
  for (const way of ways) {
    const { error } = await sceneOf((s) => {
      const dot = m.Square({ sideLength: 0.2 }).moveTo([2, 1]);
      s.add(dot);
      s.zoomedCamera.frame.moveTo(dot);
      s.wait(0.2);
      way(s, dot);
      s.wait(0.2);
    });
    // The zoomed display shows an error of the picture as many times larger as the part.
    expect(error).toBeLessThan(KEY_ERROR / 0.15);
  }
});

test("the zoomed camera has the sizes of Manim, and its small frame is no region", async () => {
  await using _run = await videoRun(await pageEngine());
  const { errors, regions } = await checked((s) => {
    const { zoomedDisplay, zoomedCamera } = s;
    expect(s.zoomedDisplay).toBe(zoomedDisplay);
    expect(s.zoomedCamera.frame).toBe(zoomedCamera.frame);
    expect(s.getZoomFactor()).toBeCloseTo(0.15);
    expect(zoomedCamera.frame.getCenter()).toEqual([0, 0]);
    expect(zoomedDisplay.displayFrame.getStrokeWidth()).toBe(3);
    expect(zoomedDisplay.getCorner(m.UR)).toEqual(m.Square().toCorner(m.UR, { buff: 0.5 }).getCorner(m.UR));
    s.activateZooming({ animate: true });
    s.add(m.Dot());
    s.play(m.FadeOut(zoomedDisplay, zoomedCamera.frame));
  });
  expect(errors).toEqual([]);
  // The display and its border, and in the last plays the dot too.
  expect(regions).toEqual([[], [3, 3], [0.16]]);
});

test("autoZoom of the zoomed camera keeps the proportions of its frame", async () => {
  await using _run = await videoRun(await pageEngine());
  const { errors } = await checked((s) => {
    const { frame } = s.zoomedCamera;
    const sizes = () => [...frame.getCenter(), frame.width, frame.height].map((n) => Math.round(n * 1000) / 1000);
    s.zoomedCamera.autoZoom(wide(), { animate: false });
    expect(sizes()).toEqual([3, 1, 4, 4]);
    s.zoomedDisplay.stretchToFitWidth(4);
    frame.replace(s.zoomedDisplay, { stretch: true }).scale(0.3);
    s.play(s.zoomedCamera.autoZoom([high()], { margin: 1 }));
    expect(sizes()).toEqual([-5, 2, 4, 3]);
    s.activateZooming();
    s.play(s.zoomedCamera.autoZoom([high(), wide()], { onlyMobjectsInFrame: true }));
    expect(sizes()).toEqual([-5, 2, 2.667, 2]);
  });
  expect(errors).toEqual([]);
});

test("the height of the camera frame sets its width", async () => {
  await using _run = await videoRun(await pageEngine());
  const { views } = await checked((s) => {
    s.play(s.camera.frame.animate.set({ height: 4 }));
    s.camera.frame.set({ height: m.FRAME_HEIGHT });
    s.play(m.FadeIn(m.Dot()));
  });
  expect(views).toEqual([
    [0, 0, 7.111],
    [0, 0, 14.222],
  ]);
});

test("the zoomed display cannot be in screen space", async () => {
  await using _run = await videoRun(await pageEngine());
  const fixed = ["zoomed-display-fixed", "add it with s.activateZooming()"];
  for (const own of [(s: m.Scene) => s.zoomedCamera.frame, (s: m.Scene) => m.VGroup(s.zoomedDisplay)])
    expect((await checked((s) => s.addFixedInFrameMobjects(own(s)))).errors).toEqual([fixed]);
});
