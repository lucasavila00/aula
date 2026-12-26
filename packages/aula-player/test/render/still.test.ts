import { readFileSync } from "node:fs";

import {
  AulaChapter,
  AulaThumbnail,
  AulaVideo,
  m,
  paragraph,
  readChapter,
  renderChapter,
  renderScene,
  say,
  show,
  videoRun,
} from "@beff/aula";
import {
  FPS,
  estimateNarration,
  fileAsset,
  type Host,
  type SceneInfo,
  stackFrames,
  getSamplerMemoized,
  type SceneFile,
} from "aula-engine";
import { slideTextScene } from "aula-project";
import { expect, test } from "vitest";

import { fitOf, paint, type ContextLike, type PathLike, type Scratch } from "../../src/render/paint.ts";
import { paintStills, STILL_SIZE, type StillSurface } from "../../src/render/still.ts";
import { lazy, resolvedVideo } from "@beff/aula/test";
import { pageEngine } from "aula-engine/test";

/** The root bag of a test. */
const tested = await pageEngine();

/** The header of the scene `scene`, read by the sampler. */
async function infoOf(scene: SceneFile): Promise<SceneInfo> {
  using loaded = (await getSamplerMemoized(tested)).load(scene);
  return loaded.info;
}

/** A path that records its calls, as in paint.test.ts. */
class Path implements PathLike {
  calls: string[] = [];
  moveTo(x: number, y: number): void {
    this.calls.push(`M ${x.toFixed(1)} ${y.toFixed(1)}`);
  }
  bezierCurveTo(): void {
    this.calls.push("C");
  }
  closePath(): void {
    this.calls.push("Z");
  }
}

/** A fake surface: canvases whose context records what it paints, and whose picture is a blob of the record. */
function surface(): { made: StillSurface<Path, string, Blob>; painted: string[][]; closed: string[] } {
  const painted: string[][] = [];
  const closed: string[] = [];
  const made: StillSurface<Path, string, Blob> = {
    makeCanvas: () => {
      const ops: string[] = [];
      painted.push(ops);
      /** The path that the painter draws on the context itself. */
      let own = new Path();
      const ctx: ContextLike<Path, string> = {
        moveTo: (x, y) => {
          own.moveTo(x, y);
        },
        bezierCurveTo: () => {
          own.bezierCurveTo();
        },
        closePath: () => {
          own.closePath();
        },
        setTransform: () => undefined,
        fillStyle: "",
        strokeStyle: "",
        globalAlpha: 1,
        globalCompositeOperation: "source-over",
        imageSmoothingQuality: "low",
        lineWidth: 1,
        lineCap: "butt",
        lineJoin: "miter",
        miterLimit: 10,
        fillRect: () => ops.push(`clear ${String(ctx.fillStyle)}`),
        clearRect: () => ops.push("clear"),
        save: () => undefined,
        restore: () => undefined,
        beginPath: () => {
          own = new Path();
        },
        rect: () => undefined,
        clip: () => undefined,
        fill: (path: Path | CanvasFillRule) =>
          ops.push(`fill ${String(ctx.fillStyle)} ${String((typeof path === "string" ? own : path).calls.length)}`),
        stroke: () => ops.push(`stroke ${String(ctx.strokeStyle)} ${ctx.globalAlpha.toFixed(2)}`),
        drawImage: (image: string) => ops.push(`picture ${image}`),
      };
      return {
        context: ctx,
        image: "canvas",
        picture: () => Promise.resolve(new Blob([ops.join("\n")], { type: "image/png" })),
      };
    },
    newPath: () => new Path(),
    bitmap: () => Promise.resolve("bitmap"),
    close: (image) => closed.push(image),
  };
  return { made, painted, closed };
}

/** The photo of the image-scene example, as the one file of `photoHost`. */
const PHOTO = new Uint8Array(
  readFileSync(new URL("../../../../fixtures/image-scene/pictures/photo.png", import.meta.url)),
);

/** A host whose one file is `photo.png`, as in picture.test.ts of the core. */
const photoHost: Host = {
  frames: (made: Error) => stackFrames(tested, made),
  name: (file) => file,
  exists: () => true,
  media: (file) => (file === "photo.png" ? { size: PHOTO.length, read: () => PHOTO } : undefined),
};

/** A scene with the photo in it, and the same scene with the photo's bytes after its PNG
 * signature zeroed, so the sampler's PNG decoder faults (#1326: the same bad scene is in
 * render-task.test.ts). */
async function photoScenes(): Promise<{ good: SceneFile; bad: SceneFile }> {
  const chapter = AulaChapter({
    id: "bank",
    heading: say`A bank in two columns`,
    metaphor: "two columns",
    ambientMotion: "off",
    timeline: () => [
      paragraph({}, {}),
      say`A photo appears.`,
      show`a photo fades in``25%`((s) => {
        s.play(m.FadeIn(m.Image(fileAsset("photo.png"))));
      }),
    ],
  });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "still",
      music: false,
      title: say`Still`,
      chapters: [lazy(chapter)],
    }),
  );
  const read = readChapter(project, 1, { host: photoHost });
  if (read.value == null) throw new Error("chapter 1 did not read");
  const drawn = renderChapter(project, 1, {
    host: photoHost,
    narration: estimateNarration(tested, project, [read.value], 1),
  });
  const good = drawn.value?.scene;
  if (good == null) throw new Error("chapter 1 did not draw");
  const bad = structuredClone(good);
  const picture = bad.pictures[0];
  if (picture == null) throw new Error("the scene has no picture");
  picture.bytes.fill(0, 8);
  return { good, bad };
}

/** The CSS colour of a hex colour, as paint.ts writes it: `rgb(255 0 0)` for `#FF0000`. */
function cssRgb(hex: string): string {
  return `rgb(${[1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)).join(" ")})`;
}

test("paintStills paints a scene at each time on its canvas, a time that comes two times one time, and a time past the end as the end (#1265)", async () => {
  await using _opened = await videoRun(await pageEngine());
  const run = renderScene((s) => {
    s.play(m.FadeIn(m.Circle({ radius: 1, color: m.RED })), { runTime: 1 });
  }, {});
  const { made, painted, closed } = surface();
  const blobs = await paintStills(await getSamplerMemoized(tested), run.scene, [0, 0, 9999], STILL_SIZE, made);
  expect(blobs).toHaveLength(3);
  const [first, again, past] = blobs;
  expect(first?.type).toBe("image/png");
  expect((await first?.text())?.split("\n")[0]).toBe("clear rgb(0 0 0)");
  // The same frame again: the same blob, painted one time.
  expect(again).toBe(first);
  expect(painted).toHaveLength(2);
  // A frame past the end paints the last frame: the circle in full.
  expect((await past?.text())?.split("\n").at(-1)).toMatch(/ 1\.00$/);
  // No picture: no bitmap to free.
  expect(closed).toEqual([]);
});

test("a still has no docked heading: the title and its chapter number do not paint, and the picture of the paragraph does (#1284)", async () => {
  await using _run = await videoRun(await pageEngine());
  const chapter = AulaChapter({
    id: "bank",
    heading: say`A bank in two columns`,
    metaphor: "two columns",
    ambientMotion: "off",
    timeline: () => [
      paragraph({}, {}),
      say`A red dot appears.`,
      show`a red dot fades in``25%`((s) => {
        s.play(m.FadeIn(m.Dot(m.ORIGIN, { radius: 0.3 }).setFill("#FF0000")));
      }),
    ],
  });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "still",
      music: false,
      title: say`Still`,
      chapters: [lazy(chapter)],
    }),
  );
  const read = readChapter(project, 1, {});
  if (read.value == null) throw new Error("chapter 1 did not read");
  const drawn = renderChapter(project, 1, {
    narration: estimateNarration(tested, project, [read.value], 1),
  });
  expect(drawn.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  const scene = drawn.value?.scene;
  if (scene == null) throw new Error("chapter 1 did not draw");
  const { made } = surface();
  const blobs = await paintStills(
    await getSamplerMemoized(tested),
    scene,
    [(await infoOf(scene)).seconds - 1 / FPS],
    STILL_SIZE,
    made,
  );
  const text = await blobs[0]?.text();
  // No docked heading (the title, in the docked colour) and no chapter number (in the accent).
  expect(text).not.toContain(`fill ${cssRgb(m.theme.picture.docked)}`);
  expect(text).not.toContain(`fill ${cssRgb(m.theme.picture.accent)}`);
  // The picture of the paragraph paints: the red dot.
  expect(text).toContain("fill rgb(255 0 0)");
});

/** The scene of a one-paragraph chapter with a red dot, of a video with a notice (`notice`) or without. */
async function dotScene(notice: boolean): Promise<SceneFile> {
  const chapter = AulaChapter({
    id: "bank",
    heading: say`A bank in two columns`,
    metaphor: "two columns",
    ambientMotion: "off",
    timeline: () => [
      paragraph({}, {}),
      say`A red dot appears.`,
      show`a red dot fades in``25%`((s) => {
        s.play(m.FadeIn(m.Dot(m.ORIGIN, { radius: 0.3 }).setFill("#FF0000")));
      }),
    ],
  });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "still",
      music: false,
      title: say`Still`,
      ...(notice ? { theme: { picture: { notice: "Confidential — do not share" } } } : {}),
      chapters: [lazy(chapter)],
    }),
  );
  const read = readChapter(project, 1, {});
  if (read.value == null) throw new Error("chapter 1 did not read");
  const drawn = renderChapter(project, 1, {
    narration: estimateNarration(tested, project, [read.value], 1),
  });
  const scene = drawn.value?.scene;
  if (scene == null) throw new Error("chapter 1 did not draw");
  return scene;
}

test("a still of a video with a notice paints the notice, in the docked colour, with the picture of the paragraph (#1344)", async () => {
  await using _run = await videoRun(await pageEngine());
  const scene = await dotScene(true);
  const { made } = surface();
  const blobs = await paintStills(
    await getSamplerMemoized(tested),
    scene,
    [(await infoOf(scene)).seconds - 1 / FPS],
    STILL_SIZE,
    made,
  );
  const text = await blobs[0]?.text();
  // Without the chrome, a still has no docked heading ("a still has no docked heading"
  // above): the fills in the docked colour are the notice, which every frame draws.
  expect(text).toContain(`fill ${cssRgb(m.theme.picture.docked)}`);
  expect(text).toContain("fill rgb(255 0 0)");
});

test("a paragraph slide of a video with a notice paints the notice with its picture, before the band (#1344)", async () => {
  await using _run = await videoRun(await pageEngine());
  const scene = await dotScene(true);
  const module = await getSamplerMemoized(tested);
  using pic = module.load(scene);
  using words = module.load(slideTextScene([["A red dot appears."]], m.theme, 28));
  const { made } = surface();
  const canvas = made.makeCanvas(1280, 720);
  const { info } = pic;
  const last = info.seconds - 1 / FPS;
  paint(
    canvas.context,
    pic.slide(last, last, false, words, 0),
    { info, paths: new Map(), textures: [] },
    fitOf(info.width, info.height, 1280, 720),
    {
      newPath: () => made.newPath(),
      pick: (...args) => module.pick(...args),
      scratch: (width, height): Scratch<Path, string> => {
        const madeCanvas = made.makeCanvas(width, height);
        return { context: madeCanvas.context, image: madeCanvas.image };
      },
    },
  );
  const text = await canvas.picture().then((blob) => blob.text());
  // The notice, in the docked colour, is scaled with the picture in the top part: it paints
  // before the solid band, as the picture does — and no docked heading paints with it (the
  // slide above, of a video with no notice, has no fill in that colour at all).
  expect(text).toContain(`fill ${cssRgb(m.theme.picture.docked)}`);
  expect(text.indexOf(`fill ${cssRgb(m.theme.picture.docked)}`)).toBeLessThan(
    text.indexOf(`fill ${cssRgb(m.theme.picture.background)}`),
  );
  expect(text.indexOf(`fill ${cssRgb(m.theme.picture.background)}`)).toBeLessThan(
    text.indexOf("fill rgb(255 255 255)"),
  );
});

test("a slide paints its paragraph's text in a solid band in the same frame as its picture, with no chrome and no shadow (#1262, #1311)", async () => {
  await using _run = await videoRun(await pageEngine());
  const chapter = AulaChapter({
    id: "bank",
    heading: say`A bank in two columns`,
    metaphor: "two columns",
    ambientMotion: "off",
    timeline: () => [
      paragraph({}, {}),
      say`A red dot appears.`,
      show`a red dot fades in``25%`((s) => {
        s.play(m.FadeIn(m.Dot(m.ORIGIN, { radius: 0.3 }).setFill("#FF0000")));
      }),
    ],
  });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "still",
      music: false,
      title: say`Still`,
      chapters: [lazy(chapter)],
    }),
  );
  const read = readChapter(project, 1, {});
  if (read.value == null) throw new Error("chapter 1 did not read");
  const drawn = renderChapter(project, 1, {
    narration: estimateNarration(tested, project, [read.value], 1),
  });
  const scene = drawn.value?.scene;
  if (scene == null) throw new Error("chapter 1 did not draw");
  const module = await getSamplerMemoized(tested);
  using pic = module.load(scene);
  using words = module.load(slideTextScene([["A red dot appears."]], m.theme, 28));
  const { made } = surface();
  const canvas = made.makeCanvas(1280, 720);
  const { info } = pic;
  const last = info.seconds - 1 / FPS;
  paint(
    canvas.context,
    pic.slide(last, last, false, words, 0),
    { info, paths: new Map(), textures: [] },
    fitOf(info.width, info.height, 1280, 720),
    {
      newPath: () => made.newPath(),
      pick: (...args) => module.pick(...args),
      scratch: (width, height): Scratch<Path, string> => {
        const madeCanvas = made.makeCanvas(width, height);
        return { context: madeCanvas.context, image: madeCanvas.image };
      },
    },
  );
  const text = await canvas.picture().then((blob) => blob.text());
  // The picture in the top part, the solid band (the scene's background colour) across the
  // bottom, and the text in the ink of the theme in the band — one frame, with no shadow.
  expect(text).toContain("fill rgb(255 0 0)");
  expect(text).toContain("fill rgb(255 255 255)");
  expect(text).toContain(`fill ${cssRgb(m.theme.picture.background)}`);
  expect(text).not.toContain("fill rgb(0 0 0)");
  expect(text.indexOf("fill rgb(255 0 0)")).toBeLessThan(text.indexOf(`fill ${cssRgb(m.theme.picture.background)}`));
  expect(text.indexOf(`fill ${cssRgb(m.theme.picture.background)}`)).toBeLessThan(
    text.indexOf("fill rgb(255 255 255)"),
  );
  // No chrome: no docked heading (its colour) in the frame.
  expect(text).not.toContain(`fill ${cssRgb(m.theme.picture.docked)}`);
});

test("a still whose picture does not decode fails with the decode message, instead of a PNG without the picture (#1326)", async () => {
  await using _run = await videoRun(await pageEngine());
  const { good, bad } = await photoScenes();
  const { made } = surface();
  // The good scene paints its picture (the fake bitmap), so the corruption is the cause.
  const last = (await infoOf(good)).seconds - 1 / FPS;
  const goodBlobs = await paintStills(await getSamplerMemoized(tested), good, [last], STILL_SIZE, made);
  expect(await goodBlobs[0]?.text()).toContain("picture bitmap");
  await expect(paintStills(await getSamplerMemoized(tested), bad, [last], STILL_SIZE, made)).rejects.toThrow(
    /^a picture of the video: PNG:/,
  );
});
