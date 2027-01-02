import { AulaChapter, m, paragraph, say, show } from "@beff/aula";
import { readChapter, renderChapter, renderScene, videoRun } from "@beff/aula/commands";
import { FPS, type SceneInfo, getSamplerMemoized, type SceneFile, stackHost } from "aula-engine";
import { slideTextScenes } from "aula-project";
import { expect, test } from "vitest";

import { photoScenes } from "../fixtures/photo.ts";
import { fitOf, paint, type ContextLike, type PathLike, type Scratch } from "../../src/render/paint.ts";
import { paintStills, STILL_SIZE, type StillSurface } from "../../src/render/still.ts";
import { resolvedVideo, textOf } from "@beff/aula/test";
import { estimateNarration, pageEngine } from "aula-engine/test";

/** The root bag of a test. */
const tested = await pageEngine();

/** What the texts of the slides take from a video with the default theme. */
const plain = { theme: m.theme, language: "en", place: { id: "aula.json", line: 1, col: 1 } } as const;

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
        canvas: "canvas",
        globalAlpha: 1,
        globalCompositeOperation: "source-over",
        imageSmoothingEnabled: true,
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

/** The CSS colour of a hex colour, as paint.ts writes it: `rgb(255 0 0)` for `#FF0000`. */
function cssRgb(hex: string): string {
  return `rgb(${[1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)).join(" ")})`;
}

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
  const project = await resolvedVideo({
    title: "Still",
    ...(notice ? { theme: { picture: { notice: "Confidential — do not share" } } } : {}),
    chapters: [chapter],
  });
  const read = readChapter(project, 1, {});
  if (read.value == null) throw new Error("chapter 1 did not read");
  const drawn = renderChapter(project, 1, {
    narration: estimateNarration(tested, project, [textOf(project, 0), read.value], 1),
  });
  expect(drawn.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  const scene = drawn.value?.scene;
  if (scene == null) throw new Error("chapter 1 did not draw");
  return scene;
}

test("paintStills paints a scene at each time on its canvas, a time that comes two times one time, and a time past the end as the end (#1265)", async () => {
  await using _opened = await videoRun(await pageEngine());
  const run = renderScene(
    (s) => {
      s.play(m.FadeIn(m.Circle({ radius: 1, color: m.RED })), { runTime: 1 });
    },
    m.BLACK,
    {},
  );
  const { made, painted, closed } = surface();
  const blobs = await paintStills(await getSamplerMemoized(tested), run.scene, [0, 0, 9999], made, STILL_SIZE);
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

test("a still has no part of the card: the title and its chapter number do not paint, and the picture of the paragraph does (#1284)", async () => {
  await using _run = await videoRun(await pageEngine());
  const scene = await dotScene(false);
  const { made } = surface();
  const blobs = await paintStills(
    await getSamplerMemoized(tested),
    scene,
    [(await infoOf(scene)).seconds - 1 / FPS],
    made,
    STILL_SIZE,
  );
  const text = await blobs[0]?.text();
  // No title and no chapter number (in the accent).
  expect(text).not.toContain(`fill ${cssRgb(m.theme.picture.heading)}`);
  expect(text).not.toContain(`fill ${cssRgb(m.theme.picture.accent)}`);
  // The picture of the paragraph paints: the red dot.
  expect(text).toContain("fill rgb(255 0 0)");
});

test("a still of a video with a notice paints the notice, in its colour, with the picture of the paragraph (#1344)", async () => {
  await using _run = await videoRun(await pageEngine());
  const scene = await dotScene(true);
  const { made } = surface();
  const blobs = await paintStills(
    await getSamplerMemoized(tested),
    scene,
    [(await infoOf(scene)).seconds - 1 / FPS],
    made,
    STILL_SIZE,
  );
  const text = await blobs[0]?.text();
  expect(text).toContain(`fill ${cssRgb(m.theme.picture.noticeColor)}`);
  expect(text).toContain("fill rgb(255 0 0)");
});

/** The scene of the text of the one slide of a video with the paragraph `text`. */
function textScene(text: string): SceneFile {
  const [scene] = slideTextScenes(tested, plain, [[{ text, sentences: [0] }]], 0.1, stackHost(tested));
  if (scene == null) throw new Error("the chapter has no scene of texts");
  return scene;
}

test("a paragraph slide of a video with a notice paints the notice with its picture, before the band (#1344)", async () => {
  await using _run = await videoRun(await pageEngine());
  const scene = await dotScene(true);
  const module = await getSamplerMemoized(tested);
  using pic = module.load(scene);
  using words = module.load(textScene("A red dot appears."));
  const { made } = surface();
  const canvas = made.makeCanvas(1280, 720);
  const { info } = pic;
  const last = info.seconds - 1 / FPS;
  paint(
    canvas.context,
    pic.slide(last, last, words, 0),
    { info, paths: new Map(), textures: [] },
    fitOf(info.width, info.height, 1280, 720),
    {
      newPath: () => made.newPath(),
      pick: (...args) => module.pick(...args),
      canvas: (_canvas, width, height): Scratch<Path, string> => {
        const madeCanvas = made.makeCanvas(width, height);
        return { context: madeCanvas.context, image: madeCanvas.image };
      },
    },
  );
  const text = await canvas.picture().then((blob) => blob.text());
  // The notice is scaled with the picture in the top part: it paints before the solid band, as
  // the picture does.
  expect(text).toContain(`fill ${cssRgb(m.theme.picture.noticeColor)}`);
  expect(text.indexOf(`fill ${cssRgb(m.theme.picture.noticeColor)}`)).toBeLessThan(
    text.indexOf(`fill ${cssRgb(m.theme.picture.background)}`),
  );
  expect(text.indexOf(`fill ${cssRgb(m.theme.picture.background)}`)).toBeLessThan(
    text.indexOf("fill rgb(255 255 255)"),
  );
});

test("a slide paints its paragraph's text in a solid band in the same frame as its picture, with no card and no shadow (#1262, #1311)", async () => {
  await using _run = await videoRun(await pageEngine());
  const scene = await dotScene(false);
  const module = await getSamplerMemoized(tested);
  using pic = module.load(scene);
  using words = module.load(textScene("A red dot appears."));
  const { made } = surface();
  const canvas = made.makeCanvas(1280, 720);
  const { info } = pic;
  const last = info.seconds - 1 / FPS;
  paint(
    canvas.context,
    pic.slide(last, last, words, 0),
    { info, paths: new Map(), textures: [] },
    fitOf(info.width, info.height, 1280, 720),
    {
      newPath: () => made.newPath(),
      pick: (...args) => module.pick(...args),
      canvas: (_canvas, width, height): Scratch<Path, string> => {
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
  // No title in the frame.
  expect(text).not.toContain(`fill ${cssRgb(m.theme.picture.heading)}`);
});

test("a still whose picture does not decode fails with the decode message, instead of a PNG without the picture (#1326)", async () => {
  await using _run = await videoRun(await pageEngine());
  const { good, bad } = await photoScenes();
  const { made } = surface();
  // The good scene paints its picture (the fake bitmap), so the corruption is the cause.
  const last = (await infoOf(good)).seconds - 1 / FPS;
  const goodBlobs = await paintStills(await getSamplerMemoized(tested), good, [last], made, STILL_SIZE);
  expect(await goodBlobs[0]?.text()).toContain("picture bitmap");
  await expect(paintStills(await getSamplerMemoized(tested), bad, [last], made, STILL_SIZE)).rejects.toThrow(
    /^a picture of the video: PNG:/,
  );
});
