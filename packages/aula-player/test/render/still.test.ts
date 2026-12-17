import { readFile } from "node:fs/promises";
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
import { estimateNarration, fileAsset, g2p, type Host, narrationScript, sceneInfo, stackFrames } from "aula-engine";
import { compileSampler } from "aula-engine/capability";
import { SLIDE_TEXT_MAX_FONT_SIZE, slideTextScene, slideWrapChars } from "aula-site";
import { expect, test } from "vitest";

import { fitOf, paint, type ContextLike, type PathLike, type Scratch } from "../../src/render/paint.ts";
import { paintStills, STILL_SIZE, type StillSurface } from "../../src/render/still.ts";
import { lazy, resolvedVideo } from "../test-inputs.ts";
import { nodeEngine } from "@beff/aula/node";

/** The engine of the tests. */
const engine = await g2p(await nodeEngine());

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
      const ctx: ContextLike<Path, string> = {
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
        fill: (path) => ops.push(`fill ${String(ctx.fillStyle)} ${String(path.calls.length)}`),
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
  frames: (made: Error) => stackFrames(engine, made),
  name: (file) => file,
  exists: () => true,
  media: (file) => (file === "photo.png" ? { size: PHOTO.length, read: () => PHOTO } : undefined),
};

/** A scene with the photo in it, and the same scene with the photo's bytes after its PNG
 * signature zeroed, so the sampler's PNG decoder faults (#1326: the same bad scene is in
 * render-task.test.ts). */
async function photoScenes(): Promise<{ good: Uint8Array; bad: Uint8Array<ArrayBuffer> }> {
  const chapter = AulaChapter({
    id: "bank",
    heading: say`A bank in two columns`,
    metaphor: "two columns",
    camera: "off",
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
    narration: estimateNarration(engine, narrationScript(engine, project, [read.value])[1] ?? [], "en"),
  });
  const good = drawn.value?.scene;
  if (good == null) throw new Error("chapter 1 did not draw");
  const bad = new Uint8Array(good);
  const picture = sceneInfo(bad).pictures[0];
  if (picture == null) throw new Error("the scene has no picture");
  bad.fill(0, picture.bytes.byteOffset + 8, picture.bytes.byteOffset + picture.bytes.length);
  return { good, bad };
}

/** The CSS colour of a hex colour, as paint.ts writes it: `rgb(255 0 0)` for `#FF0000`. */
function cssRgb(hex: string): string {
  return `rgb(${[1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)).join(" ")})`;
}

test("paintStills paints each frame of a scene on its canvas, a frame two times one time, and a frame past the end as the last (#1265)", async () => {
  await using opened = await videoRun(await nodeEngine());
  const run = renderScene((s) => {
    s.play(m.FadeIn(m.Circle({ radius: 1, color: m.RED })), { runTime: 1 });
  }, {});
  const { made, painted, closed } = surface();
  const blobs = await paintStills(
    await compileSampler((url) => readFile(url)),
    run.scene,
    [0, 0, 9999],
    STILL_SIZE,
    made,
  );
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
  await using run = await videoRun(await nodeEngine());
  const chapter = AulaChapter({
    id: "bank",
    heading: say`A bank in two columns`,
    metaphor: "two columns",
    camera: "off",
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
    narration: estimateNarration(engine, narrationScript(engine, project, [read.value])[1] ?? [], "en"),
  });
  expect(drawn.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  const scene = drawn.value?.scene;
  if (scene == null) throw new Error("chapter 1 did not draw");
  const { made } = surface();
  const blobs = await paintStills(
    await compileSampler((url) => readFile(url)),
    scene,
    [sceneInfo(scene).frames - 1],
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
async function dotScene(notice: boolean): Promise<Uint8Array> {
  const chapter = AulaChapter({
    id: "bank",
    heading: say`A bank in two columns`,
    metaphor: "two columns",
    camera: "off",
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
    narration: estimateNarration(engine, narrationScript(engine, project, [read.value])[1] ?? [], "en"),
  });
  const scene = drawn.value?.scene;
  if (scene == null) throw new Error("chapter 1 did not draw");
  return scene;
}

test("a still of a video with a notice paints the notice, in the docked colour, with the picture of the paragraph (#1344)", async () => {
  await using run = await videoRun(await nodeEngine());
  const scene = await dotScene(true);
  const { made } = surface();
  const blobs = await paintStills(
    await compileSampler((url) => readFile(url)),
    scene,
    [sceneInfo(scene).frames - 1],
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
  await using run = await videoRun(await nodeEngine());
  const scene = await dotScene(true);
  const module = await compileSampler((url) => readFile(url));
  using pic = module.load(scene);
  using words = module.load(
    slideTextScene("A red dot appears.", m.theme, SLIDE_TEXT_MAX_FONT_SIZE, slideWrapChars(SLIDE_TEXT_MAX_FONT_SIZE)),
  );
  const { made } = surface();
  const canvas = made.makeCanvas(1280, 720);
  const info = sceneInfo(scene);
  const last = Math.max(info.frames - 1, 0);
  paint(
    canvas.context,
    pic.slide(last, last, false, words),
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
  await using run = await videoRun(await nodeEngine());
  const chapter = AulaChapter({
    id: "bank",
    heading: say`A bank in two columns`,
    metaphor: "two columns",
    camera: "off",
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
    narration: estimateNarration(engine, narrationScript(engine, project, [read.value])[1] ?? [], "en"),
  });
  const scene = drawn.value?.scene;
  if (scene == null) throw new Error("chapter 1 did not draw");
  const module = await compileSampler((url) => readFile(url));
  using pic = module.load(scene);
  using words = module.load(
    slideTextScene("A red dot appears.", m.theme, SLIDE_TEXT_MAX_FONT_SIZE, slideWrapChars(SLIDE_TEXT_MAX_FONT_SIZE)),
  );
  const { made } = surface();
  const canvas = made.makeCanvas(1280, 720);
  const info = sceneInfo(scene);
  const last = Math.max(info.frames - 1, 0);
  paint(
    canvas.context,
    pic.slide(last, last, false, words),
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
  await using run = await videoRun(await nodeEngine());
  const { good, bad } = await photoScenes();
  const { made } = surface();
  // The good scene paints its picture (the fake bitmap), so the corruption is the cause.
  const last = sceneInfo(good).frames - 1;
  const goodBlobs = await paintStills(await compileSampler((url) => readFile(url)), good, [last], STILL_SIZE, made);
  expect(await goodBlobs[0]?.text()).toContain("picture bitmap");
  await expect(
    paintStills(await compileSampler((url) => readFile(url)), bad, [last], STILL_SIZE, made),
  ).rejects.toThrow(/^picture 0: PNG:/);
});
