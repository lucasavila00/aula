// The render task of the paint worker (src/workers/paint-worker.ts): the page runs each message of render/protocol.ts
// as a `take` call. The worker holds the canvas of the stage. It holds the sampler of each loaded chapter (the core wasm module of crates/aula-sampler,
// aula-engine) and paints the picture at the time that the page asks for on the canvas, with Canvas
// 2D (paint.ts). The page's thread only asks for the frame to show, so a long frame does not stop
// the controls or the sound.
//
// The pictures of a chapter (#896) are bitmaps that the bitmap worker makes (bitmaps.ts). When a chapter loads, this worker
// plans the size of each bitmap from the scene for the size of the stage in pixels (its CSS size times the device pixel
// ratio), also when the picture has fewer pixels. It sends one job at a time: first those of the chapter that shows,
// then those of the chapters after it, then the others. A chapter is prepared when it has all its bitmaps, and the page
// plays only a prepared chapter. When the stage grows, the worker asks again only for the bitmaps whose planned size is
// now larger than what they serve; until a new one is there, frames use the old one. When the stage gets smaller, it
// asks for nothing: a frame takes a smaller level, and never upscales.
//
// The scenes stay in this worker: the videos (src/saved/host.ts) load them, and the page names each one by its number
// (`getScenesMemoized`).
//
// `paintStill` paints a still of an article (#1265, still.ts) on a canvas of its own, with the same sampler module: the page
// has one.

import type { Capabilities } from "@beff/diy";
import {
  type SamplerModule,
  type SceneFile,
  type SceneSampler,
  type AssetsCapability,
  type RunStorageCapability,
  fault,
  getSamplerMemoized,
  once,
} from "aula-engine";
import type { ClockCapability } from "aula-engine/capability";

import type { Later } from "../workers/calls.ts";
import type { BitmapsCapability } from "./bitmaps.ts";
import { LIMITS } from "./limits.ts";
import { clearBars, fitOf, type Fit, paint, type PaintedScene, rowsOf, type Tools } from "./paint.ts";
import { hiddenCanvas, hiddenCanvases, stagePainter } from "./stage.ts";
import type { NextPicture } from "../saved/protocol.ts";
import { paintStills, STILL_SIZE, type StillSurface } from "./still.ts";
import {
  type CaptionPicture,
  PAINT_TIMES,
  type Prepared,
  type ShapedCaptions,
  type SlideChapterBytes,
  type ToCaption,
  type ToRender,
  type ToSlide,
} from "./protocol.ts";
import { screenGate, type ScreenCapability } from "./screen-gate.ts";

type Image = ImageBitmap | OffscreenCanvas;

/** No picture. */
const NOTHING = { index: null, seconds: 0, ambientSeconds: 0, behind: "world" } as const;

/** What the render task uses. */
type TaskIo = AssetsCapability | BitmapsCapability | ClockCapability | RunStorageCapability | ScreenCapability;

/** The answer of a message: `Prepared` for `add`, and nothing for the others. */
type Taken = Later<Prepared | null | undefined> | null | undefined;

/** A loaded chapter: its sampler and what the painter keeps. */
interface Loaded extends PaintedScene<Path2D, Image> {
  index: number;
  id: number;
  sampler: SceneSampler;
  captions: ShapedCaptions;
  /** False once the chapter is dropped: its bitmaps that are being made are closed. */
  live: boolean;
  /** The planned size of the texture of each picture, for the canvas of the last plan. */
  plans: ({ width: number; height: number } | null | undefined)[];
  /** The largest planned size that the texture of each picture serves: its level 0, or no limit
   * for a raster file that gave all its pixels. */
  serves: ({ width: number; height: number } | undefined | null)[];
  /** What waits until the chapter is prepared or dropped (`prepared`). */
  waiting: (() => void)[];
}

function close(levels: readonly Image[] | undefined | null): void {
  for (const level of levels ?? []) if ("close" in level) level.close();
}

/** The canvases of the worker and the bitmaps of the textures. `picture` gives the picture of a canvas. */
const surfaceOf = <O>(picture: (canvas: OffscreenCanvas) => Promise<O>): StillSurface<Path2D, Image, O> => ({
  makeCanvas: (width, height) => {
    const made = new OffscreenCanvas(width, height);
    const found = made.getContext("2d");
    if (found == null) throw new Error("the worker has no Canvas 2D");
    return { context: found, image: made, picture: () => picture(made) };
  },
  newPath: () => new Path2D(),
  bitmap: (level) => createImageBitmap(new ImageData(level.pixels, level.width, level.height)),
  close: (image) => {
    if (image instanceof ImageBitmap) image.close();
  },
});

/** The stills of the articles: a PNG blob each, for an `img` with its alt text. */
const STILLS = surfaceOf((canvas) => canvas.convertToBlob({ type: "image/png" }));

/** The pictures of the end of a video: a bitmap each, for a canvas of the page. */
const PICTURES = surfaceOf((canvas) => Promise.resolve(canvas.transferToImageBitmap()));

/** The scenes of the player by their numbers: those of the last state that the videos sent to the page. */
export const getScenesMemoized = (capabilities: Capabilities<RunStorageCapability>): Map<number, SceneFile> =>
  once(capabilities, "scenes", () => new Map<number, SceneFile>());

/** Paints the still of `scene` at second `seconds` (#1265): a PNG blob. */
export async function paintStill(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  scene: SceneFile,
  seconds: number,
): Promise<Blob> {
  const [picture] = await paintStills(await getSamplerMemoized(capabilities), scene, [seconds], STILLS, STILL_SIZE);
  return picture ?? fault("the still has no picture", "report it");
}

/** Paints the thumbnail `scene`, `width` pixels wide, and gives its background too. */
export async function paintPicture(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  scene: SceneFile,
  width: number,
): Promise<NextPicture> {
  const module = await getSamplerMemoized(capabilities);
  const size = { width, height: Math.round((width * 9) / 16) };
  const sampler = module.load(scene);
  const { background } = sampler.info;
  sampler.release();
  const [picture] = await paintStills(module, scene, [0], PICTURES, size);
  return { picture: picture ?? fault("the thumbnail has no picture", "report it"), background };
}

/** The worker's state of the render task, for the run of the worker: the canvas of the stage and
 * its loaded chapters, and the canvas, the picture and the chapter
 * bytes of the slides. Its clock times the paints. */
function renderWorker(capabilities: Capabilities<TaskIo>) {
  const chapters = new Map<number, Loaded>();
  let canvas: OffscreenCanvas | null | undefined = null;
  let context: OffscreenCanvasRenderingContext2D | null | undefined = null;
  /** The size of the stage in pixels: the canvas has a share of it. */
  let stage = { width: 0, height: 0 };
  /** What shows now (a chapter, its second and the second of its ambient motion), and what was painted last
   * (so a picture is not painted two times). */
  let wanted: Omit<Extract<ToRender, { kind: "show" }>, "kind"> = NOTHING;
  let painted: (typeof wanted & { chapter: Loaded | null | undefined }) | null | undefined = null;
  /** The milliseconds of each paint (the last 100 000). A benchmark reads them in the worker
   * (`pnpm bench:fps`, as `aulaPaintTimes`, which the worker's entry gives). */
  const times = once(capabilities, PAINT_TIMES, (): number[] => []);
  /** The bitmap worker has a job. */
  let making = false;
  const gate = screenGate(capabilities);
  let paintStage: ReturnType<typeof stagePainter> | null | undefined = null;
  /** The hidden canvases of the slides (paint.ts). */
  const canvases = hiddenCanvases(hiddenCanvas);

  /** What the painter makes and computes, with the one sampler module of this worker: made one time. */
  let kept: Tools<Path2D, Image> | null | undefined = null;
  const toolsOf = (module: SamplerModule): Tools<Path2D, Image> =>
    (kept ??= { newPath: () => new Path2D(), pick: module.pick.bind(module), canvas: canvases });

  /** Paints the wanted frame, when it is not the one on the canvas. */
  function draw(tools: Tools<Path2D, Image>): void {
    if (!context || !canvas) return;
    const chapter = wanted.index == null ? null : chapters.get(wanted.index);
    const { seconds, ambientSeconds, behind } = wanted;
    if (
      painted &&
      painted.chapter === chapter &&
      painted.seconds === seconds &&
      painted.ambientSeconds === ambientSeconds &&
      painted.behind === behind
    )
      return;
    painted = { ...wanted, chapter };
    if (!chapter) {
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    const start = capabilities.clock.now();
    const fit: Fit = fitOf(chapter.info.width, chapter.info.height, canvas.width, canvas.height);
    paintStage ??= stagePainter(LIMITS.surfacePixels, tools, hiddenCanvas);
    paintStage(context, chapter.sampler.frame(seconds, ambientSeconds, behind), chapter, fit);
    if (times.length >= 100_000) times.splice(0, 50_000);
    times.push(capabilities.clock.now() - start);
  }

  /** The picture of the caption that `want` asks for, or nothing when the worker does not have its chapter. It has
   * the full width of the stage: WebKit draws the letters on a very small canvas in another way. */
  async function captionPicture(want: ToCaption): Promise<CaptionPicture | null | undefined> {
    const module = await getSamplerMemoized(capabilities);
    const chapter = chapters.get(want.index);
    const shape = chapter?.captions.blocks[want.block];
    if (chapter == null || shape == null) return null;
    const { size, colors, mark, width, height: pixels, cssHeight } = want;
    const fit = fitOf(chapter.info.width, chapter.info.height, width, pixels);
    // The CSS height of the picture on the screen: the stage less the bands of its fit.
    const height = (chapter.info.height * fit.scale * cssHeight) / pixels;
    const commands = module.caption({ outlines: chapter.captions.outlines, shape, size, colors, mark, height });
    if (commands.length === 0) return null;
    // The first shape is the backdrop: the letters are in it.
    const { top, height: rows } = rowsOf(commands, fit);
    const image = new OffscreenCanvas(width, rows);
    const found = image.getContext("2d");
    if (found == null) throw new Error("the worker has no Canvas 2D");
    paint(found, commands, chapter, { ...fit, y: fit.y - top }, toolsOf(module));
    return { image: image.transferToImageBitmap(), top };
  }

  /** Frees chapter `index`. */
  function drop(index: number): void {
    const old = chapters.get(index);
    if (!old) return;
    old.live = false;
    old.sampler.release();
    for (const texture of old.textures) close(texture?.levels);
    chapters.delete(index);
    settle(old);
  }

  /** Plans the bitmaps of `chapter` again (after its load, or when the stage grows). */
  function replan(chapter: Loaded): void {
    if (chapter.info.pictures.length === 0 || !canvas) return;
    const { scale } = fitOf(chapter.info.width, chapter.info.height, stage.width, stage.height);
    chapter.plans = chapter.sampler.plan(scale);
    settle(chapter);
  }

  /** The first picture of `chapter` whose planned size is larger than what its bitmaps serve, with that size. */
  function needed(chapter: Loaded): { picture: number; width: number; height: number } | null | undefined {
    for (const [picture, plan] of chapter.plans.entries()) {
      const serves = chapter.serves[picture];
      if (plan == null || (serves != null && serves.width >= plan.width && serves.height >= plan.height)) continue;
      return { picture, ...plan };
    }
    return null;
  }

  /** Ends the waits for `chapter` when it is prepared or dropped. */
  function settle(chapter: Loaded): void {
    if (chapter.live && needed(chapter) != null) return;
    for (const done of chapter.waiting.splice(0)) done();
  }

  /** Ends when `chapter` is prepared or dropped. */
  function prepared(chapter: Loaded): Promise<void> {
    return new Promise((resolve) => {
      chapter.waiting.push(resolve);
      settle(chapter);
    });
  }

  /** The next bitmaps to make: those of the chapter that shows, of the chapters after it, then of the others. */
  function nextJob() {
    const from = wanted.index ?? 0;
    const all = [...chapters.values()].toSorted((a, b) => a.index - b.index);
    for (const chapter of [...all.filter((c) => c.index >= from), ...all.filter((c) => c.index < from)]) {
      const need = needed(chapter);
      if (need != null) return { chapter, ...need };
    }
    return null;
  }

  /** Gets the bitmaps that the chapters need, one picture at a time, until there is none. */
  async function getBitmaps(tools: Tools<Path2D, Image>): Promise<void> {
    if (making) return;
    making = true;
    for (let job = nextJob(); job != null; job = nextJob()) {
      const { chapter, picture, width, height } = job;
      const levels = await capabilities.bitmaps.make({ file: chapter.sampler.picture(picture), width, height });
      if (!chapter.live) {
        close(levels);
        continue;
      }
      const own = { width: levels[0]?.width ?? 0, height: levels[0]?.height ?? 0 };
      close(chapter.textures[picture]?.levels);
      chapter.textures[picture] = { levels, ...own };
      // A raster file gives at most its own pixels: a larger plan would make the same bitmaps.
      const all = own.width < width || own.height < height;
      chapter.serves[picture] = all ? { width: Infinity, height: Infinity } : own;
      settle(chapter);
      if (wanted.index === chapter.index) {
        painted = null;
        draw(tools);
      }
    }
    making = false;
  }

  /** Ends when each chapter that is loaded now is prepared or dropped. */
  async function allPrepared(): Promise<null> {
    await Promise.all([...chapters.values()].map(prepared));
    return null;
  }

  /** Gives the canvas `on` its share of the new size of the stage. A new size clears it. */
  function resize(on: OffscreenCanvas, { width, height, share }: Extract<ToRender, { kind: "canvas" | "size" }>): void {
    stage = { width, height };
    const [across, down] = [Math.max(1, Math.round(width * share)), Math.max(1, Math.round(height * share))];
    if (on.width !== across) on.width = across;
    if (on.height !== down) on.height = down;
  }

  /** Does what `message` asks. The answer of a message that needs bitmaps comes when they are there. */
  function apply(message: ToRender, tools: Tools<Path2D, Image>, module: SamplerModule): Taken {
    let answer: Taken = null;
    switch (message.kind) {
      case "canvas":
        canvas = message.canvas;
        context = canvas.getContext("2d");
        resize(canvas, message);
        for (const chapter of chapters.values()) replan(chapter);
        answer = { later: allPrepared() };
        break;
      case "size":
        if (canvas) {
          const grows = message.width > stage.width || message.height > stage.height;
          resize(canvas, message);
          // A larger stage can need larger bitmaps; a smaller one takes smaller levels.
          if (grows) for (const chapter of chapters.values()) replan(chapter);
        }
        answer = { later: allPrepared() };
        break;
      case "add": {
        const { index, id, captions } = message;
        const scene = getScenesMemoized(capabilities).get(id);
        // The videos dropped it: their next state takes it from the page too.
        if (scene == null) return null;
        drop(index);
        const sampler = module.load(scene);
        const chapter: Loaded = {
          index,
          id,
          info: sampler.info,
          paths: new Map(),
          textures: [],
          plans: [],
          serves: [],
          waiting: [],
          live: true,
          sampler,
          captions,
        };
        chapters.set(index, chapter);
        replan(chapter);
        answer = { later: prepared(chapter).then(() => (chapter.live ? { index, id } : null)) };
        break;
      }
      case "remove":
        drop(message.index);
        break;
      case "show":
        // The page asks for one picture at a time (client.ts): when the worker needs more than one refresh of the
        // screen, the page asks less often, and the picture follows the audio clock.
        wanted = message;
        draw(tools);
        return null;
      case "clear":
        for (const index of chapters.keys()) drop(index);
        wanted = NOTHING;
        break;
    }
    // A change of the canvas or of the chapters: paint the wanted frame again.
    painted = null;
    draw(tools);
    return answer;
  }

  /** Takes one message of the page: the frame shows when the task ends. */
  async function takeMessage(message: ToRender): Promise<Taken> {
    const module = await getSamplerMemoized(capabilities);
    const tools = toolsOf(module);
    const answer = apply(message, tools, module);
    void getBitmaps(tools);
    if (message.kind === "show") await gate();
    return answer;
  }

  // The slides of a video (#1262): the slide task paints one slide at a time, live, on the
  // slides page's canvas, with this worker's one sampler module and the player's painter
  // (paint.ts) — the same mechanics as the stills (still.ts), but on the canvas instead of
  // blobs, and with the text scene over the picture in the sampler's frame (`slide`). A
  // chapter's sampler loads when navigation needs it and is freed when another chapter's
  // comes; there is no sampler per slide. The page asks for the frames of a move between
  // slides along the chapter's own timeline (the existing ambient motion, scrubbed like
  // the player at a speed), and for the settled frame when it lands; across chapters it cuts,
  // as the video cuts to a chapter card.
  //
  // The chapter bytes never cross the page's thread (#1324): the videos (src/saved/host.ts), in
  // this worker too, give each chapter's scene and the scene of its texts (`slideChapter`) before they
  // tell the page that the chapter is ready. This worker keeps the bytes by their key, and one sampler at
  // a time. The page sends only small messages that name a chapter (`show` with its key and time). A
  // `show` that arrives before any canvas
  // paints nothing (`loadSlidePicture`, #1386).

  /** The slide canvas and what it shows now. */
  let slideCanvas: OffscreenCanvas | null | undefined = null;
  let slideContext: OffscreenCanvasRenderingContext2D | null | undefined = null;
  /** The picture scene loaded on the slide canvas, with its textures made. */
  let slidePicture: (PaintedScene<Path2D, Image> & { key: string; sampler: SceneSampler }) | null | undefined = null;
  /** The scene of the texts of a chapter, by the key of the chapter. */
  let slideText: { key: string; sampler: SceneSampler } | null | undefined = null;
  /** The last slide shown: its paint again on a resize. */
  let slideShown: Extract<ToSlide, { kind: "show" }> | null | undefined = null;
  /** The chapters whose bytes this worker has, by their key. */
  const slideChapters = new Map<string, SlideChapterBytes>();

  /** Frees the picture scene of the slide canvas and its textures. */
  function dropSlidePicture(): void {
    if (!slidePicture) return;
    slidePicture.sampler.release();
    for (const texture of slidePicture.textures) close(texture?.levels);
    slidePicture = null;
  }

  /** Loads the picture scene `scene` (of key `key`) for the slide canvas and makes its
   * textures for the canvas's size, as `paintStills` does. With no canvas given yet it loads
   * nothing and paints nothing: a page the viewer
   * toggled away from while its chapter loaded sent its `show` after its canvas was gone
   * (#1386), and the mount that replaced it gives its canvas and paints its own `show`. */
  async function loadSlidePicture(module: SamplerModule, key: string, scene: SceneFile): Promise<void> {
    dropSlidePicture();
    const loaded = module.load(scene);
    const { info } = loaded;
    if (!slideCanvas) {
      loaded.release();
      return;
    }
    const fit = fitOf(info.width, info.height, slideCanvas.width, slideCanvas.height);
    const bitmaps: Image[] = [];
    using stack = new DisposableStack();
    stack.defer(() => {
      loaded.release();
      for (const bitmap of bitmaps) if (bitmap instanceof ImageBitmap) bitmap.close();
    });
    const textures = await Promise.all(
      loaded.plan(fit.scale).map(async (plan, i) => {
        if (plan == null) return undefined;
        // A picture that does not decode faults here: the stack frees the sampler and the
        // bitmaps made, then the failure goes up to the slide task (#1326).
        const levels = module.texture(loaded.picture(i), plan.width, plan.height);
        const made = await Promise.all(
          levels.map((level) => createImageBitmap(new ImageData(level.pixels, level.width, level.height))),
        );
        bitmaps.push(...made);
        return { levels: made, width: levels[0]?.width ?? 0, height: levels[0]?.height ?? 0 };
      }),
    );
    slidePicture = {
      key,
      info,
      paths: new Map(),
      textures,
      sampler: loaded,
    };
    stack.move();
  }

  /** Paints the wanted slide frame on the slide canvas. */
  function paintSlide(message: Extract<ToSlide, { kind: "show" }>, module: SamplerModule): void {
    if (!slidePicture || !slideCanvas || !slideContext) return;
    const fit = fitOf(slidePicture.info.width, slidePicture.info.height, slideCanvas.width, slideCanvas.height);
    const { seconds, ambientSeconds, textSeconds } = message;
    const { sampler } = slidePicture;
    const commands =
      textSeconds == null
        ? sampler.frame(seconds, ambientSeconds, "world")
        : sampler.slide(
            seconds,
            ambientSeconds,
            (slideText ?? fault("the slides have no texts", "report it")).sampler,
            textSeconds,
          );
    paint(slideContext, commands, slidePicture, fit, toolsOf(module));
    clearBars(slideContext, fit);
  }

  /** Takes one slide message: gives the canvas, sizes it, or paints one slide frame. */
  async function takeSlide(message: ToSlide): Promise<void> {
    const module = await getSamplerMemoized(capabilities);
    switch (message.kind) {
      case "canvas":
        slideCanvas = message.canvas;
        slideCanvas.width = message.width;
        slideCanvas.height = message.height;
        slideContext = slideCanvas.getContext("2d");
        return;
      case "size":
        if (slideCanvas && (slideCanvas.width !== message.width || slideCanvas.height !== message.height)) {
          slideCanvas.width = message.width;
          slideCanvas.height = message.height;
          if (slideShown && slidePicture) paintSlide(slideShown, module);
        }
        return;
      case "show": {
        if (slidePicture?.key !== message.key) {
          const chapter = slideChapters.get(message.key) ?? fault("the slides have no such chapter", "report it");
          await loadSlidePicture(module, message.key, chapter.scene);
        }
        if (message.textSeconds != null && slideText?.key !== message.key) {
          slideText?.sampler.release();
          const texts = slideChapters.get(message.key)?.texts ?? fault("the slides have no texts", "report it");
          slideText = { key: message.key, sampler: module.load(texts) };
        }
        slideShown = message;
        paintSlide(message, module);
        return;
      }
      default:
        message satisfies never;
    }
  }

  return {
    take: takeMessage,
    caption: captionPicture,
    slide: takeSlide,
    slideChapter: (chapter: SlideChapterBytes): void => {
      slideChapters.set(chapter.key, chapter);
    },
  };
}

/** The render task's state of this worker, made on its first task. */
const getRenderWorkerMemoized = (capabilities: Capabilities<TaskIo>): ReturnType<typeof renderWorker> =>
  once(capabilities, "render-worker", () => renderWorker(capabilities));

/** Takes one message of the page: the frame shows when the task ends. The answer is the one of `ToRender`. */
export function take(capabilities: Capabilities<TaskIo>, message: ToRender): Promise<Taken> {
  return getRenderWorkerMemoized(capabilities).take(message);
}

/** Makes the picture of a caption. */
export function caption(
  capabilities: Capabilities<TaskIo>,
  message: ToCaption,
): Promise<CaptionPicture | null | undefined> {
  return getRenderWorkerMemoized(capabilities).caption(message);
}

/** Keeps the bytes of a chapter for its slides. */
export function slideChapter(capabilities: Capabilities<TaskIo>, chapter: SlideChapterBytes): void {
  getRenderWorkerMemoized(capabilities).slideChapter(chapter);
}

/** Takes one slide message: gives the canvas, sizes it, or paints one slide frame. */
export function slide(capabilities: Capabilities<TaskIo>, message: ToSlide): Promise<void> {
  return getRenderWorkerMemoized(capabilities).slide(message);
}
