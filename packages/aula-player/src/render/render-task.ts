// The render task of the player's pool (src/pool/): the page runs each message of render/protocol.ts
// as a `take` task with the affinity "render", so one worker holds the canvas of the stage. That
// worker holds the sampler of each loaded chapter (the core wasm module of crates/aula-sampler,
// aula-engine) and paints the frame that the page asks for on the canvas, with Canvas
// 2D (paint.ts). The page's thread only asks for the frame to show, so a long frame does not stop
// the controls or the sound.
//
// The worker also makes the textures of the pictures (#896), with the Rust code of the export: when
// a chapter loads, it plans each texture from the scene for the backing size of the canvas (its CSS
// size times the device pixel ratio). Each "texture" task makes one texture with its mip chain, so
// the frames that the page asks for are painted between them (client.ts asks for these tasks while
// a task says that more textures wait). When the backing size grows, it makes again only the
// textures whose planned size is now larger than their level 0; until a new texture is ready,
// frames use the old one. When the backing size gets smaller, it makes nothing: a frame takes a
// smaller level, and never upscales.
//
// The `stills` task paints the stills of a chapter of an article (#1265, still.ts) on canvases of
// its own, with the same sampler module: the page has one.

import type { Capabilities } from "@beff/diy";
import {
  type FrameCommands,
  type Overlay,
  type SamplerModule,
  type SceneSampler,
  type AssetsCapability,
  type RunStorageCapability,
  getEngineMemoized,
  getSamplerMemoized,
  once,
} from "aula-engine";
import type { ClockCapability } from "aula-engine/capability";

import { fitOf, type Fit, paint, type PaintedScene, type Scratch, type Tools } from "./paint.ts";
import { paintStills, STILL_SIZE, type StillSurface, THUMBNAIL_SIZE } from "./still.ts";
import {
  PAINT_TIMES,
  type Rendered,
  type RenderScene,
  type SlideChapterBytes,
  type ToRender,
  type ToSlide,
  type TextureMade,
} from "./protocol.ts";

type Image = ImageBitmap | OffscreenCanvas;

/** A loaded chapter: its sampler and what the painter keeps. */
interface Loaded extends PaintedScene<Path2D, Image> {
  index: number;
  id: number;
  sampler: SceneSampler;
  /** The lines of each caption block of the chapter. */
  captions: readonly (readonly string[])[];
  /** The textures made for this scene, the ones made again too. */
  made: number;
  /** False once the chapter is dropped: its textures that are being made are closed. */
  live: boolean;
  /** The planned size of the texture of each picture, for the canvas of the last plan. */
  plans: ({ width: number; height: number } | null | undefined)[];
  /** The largest planned size that the texture of each picture serves: its level 0, or no limit
   * for a raster file that gave all its pixels. */
  serves: ({ width: number; height: number } | undefined | null)[];
}

/** The commands of `overlay` as the painter reads a frame's: the commands, then their outlines. */
function commandsOf(overlay: Overlay): FrameCommands {
  const words = new Uint32Array(overlay.commands.length + overlay.geometry.length);
  words.set(overlay.commands);
  words.set(overlay.geometry, overlay.commands.length);
  return {
    words,
    floats: new Float32Array(words.buffer),
    // Every path of an overlay is in its geometry (path id 0): it reads no words of a scene.
    scene: 0,
    commands: 0,
    length: overlay.commands.length,
    geometry: overlay.commands.length,
    geometryLength: overlay.geometry.length,
  };
}

function close(levels: readonly Image[] | undefined | null): void {
  for (const level of levels ?? []) if (level instanceof ImageBitmap) level.close();
}

/** A surface of canvases of the worker and bitmaps of the textures, whose canvas gives the picture
 * `picture` makes of it. */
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
const STILLS = surfaceOf((made) => made.convertToBlob({ type: "image/png" }));
/** The thumbnails: the bitmap of the canvas, which moves to the page with no PNG to make and
 * decode. */
const THUMBNAILS = surfaceOf((made) => Promise.resolve(made.transferToImageBitmap()));

/** Paints the still of each frame of `frames` of `scene` (#1265): a PNG blob each, in order. */
export async function stills(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  { scene, frames }: { scene: Uint8Array<ArrayBuffer>; frames: number[] },
): Promise<Blob[]> {
  return paintStills(await getSamplerMemoized(capabilities), scene, frames, STILL_SIZE, STILLS);
}

/** Paints the thumbnail scene `scene` (ADR 16): the bitmap of its one frame, at `THUMBNAIL_SIZE`. */
export async function thumbnail(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  { scene }: { scene: Uint8Array<ArrayBuffer> },
): Promise<ImageBitmap> {
  const [picture] = await paintStills(await getSamplerMemoized(capabilities), scene, [0], THUMBNAIL_SIZE, THUMBNAILS);
  if (picture == null) throw new Error("the thumbnail has no picture");
  return picture;
}

/** The worker's state of the render task, for the run of the worker: the canvas of the stage and
 * its loaded chapters, the scene bytes of the player, and the canvas, the picture and the chapter
 * bytes of the slides. Its clock times the paints. */
function renderWorker(capabilities: Capabilities<AssetsCapability | ClockCapability | RunStorageCapability>) {
  const chapters = new Map<number, Loaded>();
  let canvas: OffscreenCanvas | null | undefined = null;
  let context: OffscreenCanvasRenderingContext2D | null | undefined = null;
  /** What shows now (a chapter, its second and the second of its camera), and what was painted last
   * (so a frame is not painted two times). A frame is painted again when its camera frame changes. */
  let wanted: { index: number | null | undefined; seconds: number; camera: number } = {
    index: null,
    seconds: 0,
    camera: 0,
  };
  let painted:
    | { index: number | null | undefined; frame: number; camera: number; chapter: Loaded | null | undefined }
    | null
    | undefined = null;
  /** The caption that the page asks for, the picture of it (the engine's commands) and the key of
   * what that picture shows. */
  let captionWanted: Extract<ToRender, { kind: "caption" }> | null | undefined = null;
  let over: { index: number; commands: FrameCommands } | null | undefined = null;
  let overKey = "";
  /** The milliseconds of each paint (the last 100 000). A benchmark reads them in the worker
   * (`pnpm bench:fps`, as `aulaPaintTimes`, which the worker's entry gives). */
  const times = once(capabilities, PAINT_TIMES, (): number[] => []);
  /** The chapters with textures to make, in order. */
  const planning = new Set<Loaded>();
  /** The scratch canvas of the blend of two levels: at the size of the blend that uses it. A canvas
   * that only grew gave other pixels in WebKit: the same frame then had other pixels after a frame
   * with a larger blend (the golden frame picture-zoom after picture-zoom-middle). */
  let scratch: Scratch<Path2D, Image> | null | undefined = null;

  function scratchOf(width: number, height: number): Scratch<Path2D, Image> {
    if (scratch == null || !(scratch.image instanceof OffscreenCanvas)) {
      const image = new OffscreenCanvas(width, height);
      const found = image.getContext("2d");
      if (found == null) throw new Error("the worker has no Canvas 2D");
      scratch = { context: found, image };
    } else if (scratch.image.width !== width || scratch.image.height !== height) {
      scratch.image.width = width;
      scratch.image.height = height;
    }
    return scratch;
  }

  /** What the painter makes and computes, with the sampler module `module`. */
  const toolsOf = (module: SamplerModule): Tools<Path2D, Image> => ({
    newPath: () => new Path2D(),
    pick: (...args) => module.pick(...args),
    scratch: scratchOf,
  });

  /** Paints the wanted frame, when it is not the one on the canvas. */
  function draw(tools: Tools<Path2D, Image>): void {
    if (!context || !canvas) return;
    const chapter = wanted.index == null ? null : chapters.get(wanted.index);
    // The sampler finds the frames of the seconds (`frame_at` of crates/aula-sampler).
    const frame = chapter ? chapter.sampler.frameAt(wanted.seconds) : 0;
    const camera = chapter ? chapter.sampler.frameAt(wanted.camera) : 0;
    if (painted && painted.chapter === chapter && painted.frame === frame && painted.camera === camera) return;
    painted = { index: wanted.index, frame, camera, chapter };
    if (!chapter) {
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    const start = capabilities.clock.now();
    const fit: Fit = fitOf(chapter.info.width, chapter.info.height, canvas.width, canvas.height);
    paint(context, chapter.sampler.frame(frame, camera), chapter, fit, tools);
    // The caption after the frame, as the export draws it.
    if (over != null && over.index === chapter.index) {
      const lift = captionWanted?.lift ?? 0;
      paint(context, over.commands, chapter, { ...fit, y: fit.y - lift * canvas.height }, tools);
    }
    if (times.length >= 100_000) times.splice(0, 50_000);
    times.push(capabilities.clock.now() - start);
  }

  /** Makes the picture of the wanted caption from the lines of its chapter, when it changed (the
   * engine of the worker loads on the first), and paints the frame again. */
  async function paintCaption(tools: Tools<Path2D, Image>): Promise<void> {
    const want = captionWanted;
    const chapter = want == null ? null : chapters.get(want.index);
    const lines = want?.block == null ? null : chapter?.captions[want.block];
    // The CSS height of the picture on the screen: the stage less the bands of its fit.
    const height =
      chapter && canvas
        ? (chapter.info.height * fitOf(chapter.info.width, chapter.info.height, canvas.width, canvas.height).scale) /
          (canvas.height / (want?.height ?? canvas.height))
        : 0;
    const key =
      want && chapter && lines && height > 0
        ? JSON.stringify([chapter.id, want.block, want.size, want.colors, want.mark, Math.round(height * 10)])
        : "";
    if (key !== overKey) {
      overKey = key;
      over = null;
      if (want && chapter && lines && height > 0) {
        const { engine } = await getEngineMemoized(capabilities);
        // A later message changed the caption while the engine loaded.
        if (overKey !== key) return;
        const mark = want.mark == null ? undefined : want.mark;
        over = {
          index: chapter.index,
          commands: commandsOf(engine.captionPicture([...lines], want.size, want.colors, mark, height)),
        };
      }
    }
    painted = null;
    draw(tools);
  }

  /** Frees chapter `index`. */
  function drop(index: number): void {
    const old = chapters.get(index);
    if (!old) return;
    old.live = false;
    planning.delete(old);
    old.sampler.release();
    for (const texture of old.textures) close(texture?.levels);
    chapters.delete(index);
  }

  /** Plans the textures of `chapter` again (after its load, or when the canvas grows). */
  function replan(chapter: Loaded): void {
    if (chapter.info.pictures.length === 0 || !canvas) return;
    const scale = fitOf(chapter.info.width, chapter.info.height, canvas.width, canvas.height).scale;
    chapter.plans = chapter.sampler.plan(scale);
    planning.add(chapter);
  }

  /** The first picture of `chapter` whose planned size is larger than what its texture serves. */
  function needed(chapter: Loaded): number | null | undefined {
    for (const [i, plan] of chapter.plans.entries()) {
      const serves = chapter.serves[i];
      if (plan == null || (serves != null && serves.width >= plan.width && serves.height >= plan.height)) continue;
      return i;
    }
    return null;
  }

  /** Makes the next texture that a planned chapter needs, if there is one. */
  async function makeTexture(tools: Tools<Path2D, Image>): Promise<TextureMade | null | undefined> {
    for (const chapter of planning) {
      const i = needed(chapter);
      const plan = i == null ? null : chapter.plans[i];
      if (i == null || !plan) {
        planning.delete(chapter);
        continue;
      }
      // A picture that does not decode faults here: the task fails, and the page shows the error
      // screen with the decode message (#1326), instead of a frame with the picture missing.
      const levels = chapter.sampler.texture(i, plan.width, plan.height);
      const bitmaps = await Promise.all(
        levels.map((l) => createImageBitmap(new ImageData(l.pixels, l.width, l.height))),
      );
      if (!chapter.live) {
        close(bitmaps);
        return null;
      }
      const width = levels[0]?.width ?? 0;
      const height = levels[0]?.height ?? 0;
      close(chapter.textures[i]?.levels);
      chapter.textures[i] = { levels: bitmaps, width, height };
      // A raster file gives at most its own pixels: a larger plan would make the same texture.
      const all = width < plan.width || height < plan.height;
      chapter.serves[i] = all ? { width: Infinity, height: Infinity } : { width, height };
      chapter.made += 1;
      painted = null;
      draw(tools);
      return { index: chapter.index, id: chapter.id, made: chapter.made };
    }
    return null;
  }

  /** The bytes of the player's scenes that came on the scene port, by their id, and the `add`
   * tasks that wait for theirs (protocol.ts `RenderScene`). An `add` takes its bytes out. */
  const scenes = new Map<number, Uint8Array<ArrayBuffer>>();
  const sceneWaiters = new Map<number, (scene: Uint8Array<ArrayBuffer>) => void>();

  /** Installs the listener of the page's scene port. */
  function listenScenes(port: MessagePort): void {
    port.addEventListener("message", ({ data }: MessageEvent<RenderScene>) => {
      const wake = sceneWaiters.get(data.id);
      sceneWaiters.delete(data.id);
      if (wake) wake(data.scene);
      else scenes.set(data.id, data.scene);
    });
    port.start();
  }

  /** The bytes of scene `id`, when they arrive: the page posts them before the `add`, but on
   * another channel. */
  function sceneBytes(id: number): Promise<Uint8Array<ArrayBuffer>> {
    const found = scenes.get(id);
    scenes.delete(id);
    if (found) return Promise.resolve(found);
    return new Promise((resolve) => sceneWaiters.set(id, resolve));
  }

  function apply(
    message: ToRender,
    module: SamplerModule,
    scene: Uint8Array<ArrayBuffer> | null | undefined,
  ): Promise<TextureMade | null | undefined> | null | undefined {
    const tools = toolsOf(module);
    switch (message.kind) {
      case "canvas":
        canvas = message.canvas;
        canvas.width = message.width;
        canvas.height = message.height;
        context = canvas.getContext("2d", { alpha: false });
        for (const chapter of chapters.values()) replan(chapter);
        break;
      case "size":
        if (canvas && (canvas.width !== message.width || canvas.height !== message.height)) {
          const grows = message.width > canvas.width || message.height > canvas.height;
          canvas.width = message.width;
          canvas.height = message.height;
          // A larger canvas can need larger textures; a smaller one takes smaller levels.
          if (grows) for (const chapter of chapters.values()) replan(chapter);
          // The caption keeps its CSS size: its picture is made again for the new fit.
          if (captionWanted != null) return paintCaption(tools).then(() => null);
        }
        break;
      case "add": {
        if (scene == null) throw new Error(`the scene ${String(message.id)} came without its bytes`);
        drop(message.index);
        const loaded = module.load(scene);
        const chapter: Loaded = {
          index: message.index,
          id: message.id,
          info: loaded.info,
          paths: new Map(),
          textures: [],
          plans: [],
          serves: [],
          made: 0,
          live: true,
          sampler: loaded,
          captions: message.captions,
        };
        chapters.set(message.index, chapter);
        replan(chapter);
        // The caption of this chapter takes its new lines.
        if (captionWanted?.index === message.index) return paintCaption(tools).then(() => null);
        break;
      }
      case "remove":
        drop(message.index);
        break;
      case "show":
        // The page asks for one frame at a time, the last that it wants (client.ts): when the worker
        // is late, the frames between are skipped, and the picture follows the audio clock.
        wanted = { index: message.index, seconds: message.seconds, camera: message.camera };
        draw(tools);
        return null;
      case "texture":
        return makeTexture(tools);
      case "caption":
        captionWanted = message;
        return paintCaption(tools).then(() => null);
      case "clear":
        for (const index of chapters.keys()) drop(index);
        wanted = { index: null, seconds: 0, camera: 0 };
        break;
    }
    // A change of the canvas or of the chapters: paint the wanted frame again.
    painted = null;
    draw(tools);
    return null;
  }

  /** Takes one message of the page: the frame shows when the task ends. It says whether textures
   * wait to be made (the page then asks for "texture" tasks), and the texture that it made. */
  async function takeMessage(message: ToRender): Promise<Rendered> {
    const module = await getSamplerMemoized(capabilities);
    const scene = message.kind === "add" ? await sceneBytes(message.id) : null;
    const made = await apply(message, module, scene);
    return { made, more: planning.size > 0 };
  }

  // The slides of a video (#1262): the slide task paints one slide at a time, live, on the
  // slides page's canvas, with this worker's one sampler module and the player's painter
  // (paint.ts) — the same mechanics as the stills (still.ts), but on the canvas instead of
  // blobs, and with the text scene over the picture in the sampler's frame (`slide`). A
  // chapter's sampler loads when navigation needs it and is freed when another chapter's
  // comes; there is no sampler per slide. The page asks for the frames of a move between
  // slides along the chapter's own timeline (the existing engine/camera path, scrubbed like
  // the player at a speed), and for the settled frame when it lands; across chapters it cuts,
  // as the video cuts to a chapter card.
  //
  // The chapter bytes never cross the page's thread (#1324): the build worker sends each
  // chapter's scene and text scenes straight to this worker over a `MessagePort` between the
  // two, with their buffers transferred (`slidePort`, installed one time). This worker keeps
  // the transferred bytes by their key until the files change (`forget`), as the page kept
  // the chapters until then before; only the bytes are kept, one sampler at a time. The page
  // sends only small messages that name a chapter (`show` with its key and frame), and a
  // `show` whose chapter has not arrived yet waits here for its bytes: the build worker sends
  // the bytes before it tells the page the chapter is ready, but the two messages travel to
  // different workers, so the wait is what orders them. A `show` that arrives before any canvas
  // paints nothing instead (`loadSlidePicture`, #1386).

  /** The slide canvas and what it shows now. */
  let slideCanvas: OffscreenCanvas | null | undefined = null;
  let slideContext: OffscreenCanvasRenderingContext2D | null | undefined = null;
  /** The picture scene loaded on the slide canvas, with its textures made. */
  let slidePicture:
    | (PaintedScene<Path2D, Image> & { key: string; sampler: SceneSampler; last: number })
    | null
    | undefined = null;
  /** The text scene loaded over the picture, by its key. */
  let slideText: { key: string; sampler: SceneSampler } | null | undefined = null;
  /** The last slide shown: its paint again on a resize. */
  let slideShown: Extract<ToSlide, { kind: "show" }> | null | undefined = null;
  /** The chapter bytes this worker has received, by their key, and the `show`s that wait for a
   * key's bytes. Kept until the files change, as the page kept the chapters until then. */
  const slideChapters = new Map<string, SlideChapterBytes>();
  const slideWaiters = new Map<string, ((chapter: SlideChapterBytes | undefined | null) => void)[]>();

  /** Keeps a chapter's bytes and wakes the `show`s that wait for them. */
  function rememberChapter(chapter: SlideChapterBytes): void {
    slideChapters.set(chapter.key, chapter);
    const waiters = slideWaiters.get(chapter.key);
    if (waiters == null) return;
    slideWaiters.delete(chapter.key);
    for (const wake of waiters) wake(chapter);
  }

  /** The bytes of chapter `key`, when they arrive: the metadata reached the page and its
   * `show` came here, but the bytes travel from the build worker on their own port (#1324). */
  function chapterBytes(key: string): Promise<SlideChapterBytes | undefined | null> {
    const found = slideChapters.get(key);
    if (found != null) return Promise.resolve(found);
    return new Promise((resolve) => {
      const waiters = slideWaiters.get(key) ?? [];
      waiters.push(resolve);
      slideWaiters.set(key, waiters);
    });
  }

  /** Installs the listener of the port from the build worker (#1324): the build task lives in
   * its worker on its port, and so does this one, in this worker, after the task returns. */
  function listenSlides(port: MessagePort): void {
    port.addEventListener("message", (event: MessageEvent<SlideChapterBytes>) => {
      rememberChapter(event.data);
    });
    port.start();
  }

  /** Drops every kept chapter byte and wakes the `show`s that wait for them with none: the
   * files changed, so a wait for the old files' chapter paints nothing. */
  function forgetSlides(): void {
    slideChapters.clear();
    for (const waiters of slideWaiters.values()) for (const wake of waiters) wake(undefined);
    slideWaiters.clear();
    slideText?.sampler.release();
    slideText = null;
    slideShown = null;
    dropSlidePicture();
  }

  /** Frees the picture scene of the slide canvas and its textures. */
  function dropSlidePicture(): void {
    if (!slidePicture) return;
    slidePicture.sampler.release();
    for (const texture of slidePicture.textures) close(texture?.levels);
    slidePicture = null;
  }

  /** Loads the picture scene `scene` (of key `key`) for the slide canvas and makes its
   * textures for the canvas's size, as `paintStills` does. With no canvas given yet it loads
   * nothing and paints nothing, as a `show` whose bytes never came does: a page the viewer
   * toggled away from while its chapter loaded sent its `show` after its canvas was gone
   * (#1386), and the mount that replaced it gives its canvas and paints its own `show`. */
  async function loadSlidePicture(module: SamplerModule, key: string, scene: Uint8Array<ArrayBuffer>): Promise<void> {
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
        const levels = loaded.texture(i, plan.width, plan.height);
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
      last: Math.max(info.frames - 1, 0),
    };
    stack.move();
  }

  /** Paints the wanted slide frame on the slide canvas. */
  function paintSlide(message: Extract<ToSlide, { kind: "show" }>, module: SamplerModule): void {
    if (!slidePicture || !slideCanvas || !slideContext) return;
    const frame = Math.min(Math.max(Math.round(message.frame), 0), slidePicture.last);
    const fit = fitOf(slidePicture.info.width, slidePicture.info.height, slideCanvas.width, slideCanvas.height);
    paint(
      slideContext,
      slidePicture.sampler.slide(frame, message.camera, message.chrome, slideText?.sampler),
      slidePicture,
      fit,
      toolsOf(module),
    );
  }

  /** Takes one slide message: gives the canvas, sizes it, or paints one slide frame. */
  async function takeSlide(message: ToSlide): Promise<{ frame: number }> {
    const module = await getSamplerMemoized(capabilities);
    switch (message.kind) {
      case "canvas":
        slideCanvas = message.canvas;
        slideCanvas.width = message.width;
        slideCanvas.height = message.height;
        slideContext = slideCanvas.getContext("2d", { alpha: false });
        return { frame: -1 };
      case "size":
        if (slideCanvas && (slideCanvas.width !== message.width || slideCanvas.height !== message.height)) {
          slideCanvas.width = message.width;
          slideCanvas.height = message.height;
          if (slideShown && slidePicture) paintSlide(slideShown, module);
        }
        return { frame: slideShown?.frame ?? -1 };
      case "show": {
        if (slidePicture?.key !== message.key) {
          // The chapter's sampler loads here, from the transferred bytes, as it did when the
          // page posted them (#1324): the bytes arrived from the build worker on the port.
          const chapter = await chapterBytes(message.key);
          if (chapter == null || chapter.scene.byteLength === 0) return { frame: message.frame };
          await loadSlidePicture(module, message.key, chapter.scene);
        }
        if (message.textKey !== slideText?.key) {
          slideText?.sampler.release();
          slideText = null;
          if (message.textKey != null) {
            // The text bytes of this chapter arrived with its scene, in the one message.
            const text = slideChapters.get(message.key)?.texts.find((one) => one.textKey === message.textKey)?.text;
            if (text != null && text.byteLength > 0) {
              slideText = { key: message.textKey, sampler: module.load(text) };
            }
          }
        }
        slideShown = message;
        paintSlide(message, module);
        return { frame: message.frame };
      }
      case "forget":
        forgetSlides();
        return { frame: -1 };
      default:
        return message satisfies never;
    }
  }

  return { take: takeMessage, scenePort: listenScenes, slidePort: listenSlides, slide: takeSlide };
}

/** The render task's state of this worker, made on its first task. */
const getRenderWorkerMemoized = (
  capabilities: Capabilities<AssetsCapability | ClockCapability | RunStorageCapability>,
): ReturnType<typeof renderWorker> => once(capabilities, "render-worker", () => renderWorker(capabilities));

/** Installs the listener of the page's scene port. */
export function scenePort(
  capabilities: Capabilities<AssetsCapability | ClockCapability | RunStorageCapability>,
  { port }: { port: MessagePort },
): Promise<void> {
  getRenderWorkerMemoized(capabilities).scenePort(port);
  return Promise.resolve();
}

/** Takes one message of the page: the frame shows when the task ends. It says whether textures
 * wait to be made (the page then asks for "texture" tasks), and the texture that it made. */
export function take(
  capabilities: Capabilities<AssetsCapability | ClockCapability | RunStorageCapability>,
  message: ToRender,
): Promise<Rendered> {
  return getRenderWorkerMemoized(capabilities).take(message);
}

/** Installs the listener of the port from the build worker: the build task lives in its worker
 * on its port, and so does this one, in this worker, after the task returns. */
export function slidePort(
  capabilities: Capabilities<AssetsCapability | ClockCapability | RunStorageCapability>,
  { port }: { port: MessagePort },
): Promise<void> {
  getRenderWorkerMemoized(capabilities).slidePort(port);
  return Promise.resolve();
}

/** Takes one slide message: gives the canvas, sizes it, or paints one slide frame. */
export function slide(
  capabilities: Capabilities<AssetsCapability | ClockCapability | RunStorageCapability>,
  message: ToSlide,
): Promise<{ frame: number }> {
  return getRenderWorkerMemoized(capabilities).slide(message);
}
