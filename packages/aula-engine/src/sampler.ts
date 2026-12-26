// The sampler of the scene of a chapter (crates/aula-scene): it reads the header of the scene and
// samples the picture at a time in seconds, in a small core wasm module (crates/aula-sampler, built to
// generated/sampler.wasm by scripts/engine-build.ts). No TypeScript reads the bytes of a scene. The render
// worker of the web app paints its commands with Canvas 2D; the export draws the same commands
// with vello_cpu. The same module makes the textures of the pictures (crates/aula-texture), as the
// export does.
//
// The commands are `u32` words; a number is the bits of an `f32`:
// - CLEAR (0): red, green, blue;
// - FILL (1): path id, path word, the transform a b c d e f, red, green, blue, opacity;
// - STROKE (2): as FILL, then the width and `cap | join << 8`;
// - PICTURE (3): the picture, the transform, the opacity.
// A slide (`SceneSampler.slide`, #1262, #1311) is these commands scaled into a frame's top
// part, a solid band across its bottom third (one fill of the frame's background colour), and
// the commands of a text scene in the band, their outlines copied into the frame's geometry
// with id 0: the same painter draws the picture and the text beyond the band, and no other op
// is needed. The text scene puts its text centred, sized to the band's inner box; the sampler
// moves it into the band.
// A path id that is not 0 is outline `id - 1` of the scene: it is at that word of the words of
// the scene (from `FrameCommands.scene`), and it is the same on each frame that shows it. Id 0 is an
// outline between two outlines, at that word of the frame's geometry. An outline is the number of
// paths, then for each path the number of points, 1 when it is closed, and the points (x, y): the
// start, then the two handles and the end of each cubic. The transform places the outline.

import type { Capabilities } from "@beff/diy";

import { SAMPLER } from "./capability.ts";
import { fault } from "./errors.ts";
import type { AssetsCapability } from "./files.ts";
import { once, type RunStorageCapability } from "./run-storage.ts";
import type { CoreModule } from "./load.ts";
import * as engineConstants from "./generated/constants.ts";
import type { CaptionColors, CaptionSize } from "./generated/contract.ts";
import type { SceneFile, ScenePicture } from "./generated/interfaces/aula-engine-engine.js";
import type { SamplerExports } from "./generated/sampler-exports.ts";
import { problemOf, type SavedTimeline, savedTimeline, SavedVideo, stage } from "./saved-video.ts";

/** The ops of the commands. */
export const { OP } = engineConstants;

/** One picture of a scene: its size in pixels. */
interface PictureInfo {
  width: number;
  height: number;
}

/** What a painter needs of the header of a scene, read by the sampler. */
export interface SceneInfo {
  width: number;
  height: number;
  /** The length. */
  seconds: number;
  /** The colour behind everything: red, green, blue, each 0..=1. */
  background: [number, number, number];
  pictures: PictureInfo[];
}

/** The planned size of the texture of a picture, in pixels of the output. */
export interface TexturePlan {
  width: number;
  height: number;
}

/** One level of a texture: RGBA bytes with straight alpha, as `ImageData` takes them (a copy). */
export interface TextureLevel {
  width: number;
  height: number;
  pixels: Uint8ClampedArray<ArrayBuffer>;
}

/** The part of the WebAssembly API that the load uses (the lib of this package has no
 * WebAssembly types). */
declare const WebAssembly: {
  instantiate(module: CoreModule): Promise<{ exports: unknown }>;
};

/** The commands of one frame, in the memory of the sampler. `words` and `floats` are views of all
 * of its memory; the commands, the geometry and the words of the scene are word offsets in them.
 * The object and its views are the same from frame to frame (no allocation in play) and valid
 * until the next call. */
export interface FrameCommands {
  words: Uint32Array;
  floats: Float32Array;
  /** The word where the words of the scene start: a path id that is not 0 is at a word of them. */
  scene: number;
  /** The word where the commands start, and their number of words. */
  commands: number;
  length: number;
  /** The word where the outlines between keys start, and their number of words. */
  geometry: number;
  geometryLength: number;
}

/** The number of each size and of the colours of a caption in the sampler. */
const CAPTION_SIZE: Record<CaptionSize, number> = { small: 0, medium: 1, large: 2 };
const CAPTION_COLORS: Record<CaptionColors, number> = { "white-on-dark": 0, "yellow-on-dark": 1 };

/** A caption to draw over a frame. */
export interface Caption {
  /** The outlines of the glyphs of the captions of its video (`TimedVideo.outlines`). */
  outlines: Int32Array;
  /** The shape of its block (`CaptionBlock.shape`). */
  shape: Int32Array;
  size: CaptionSize;
  colors: CaptionColors;
  /** The index of the spoken word: it has the colour of the text, and the others are dimmer. */
  mark: number | null | undefined;
  /** The height of the picture on the screen in CSS pixels: the caption has the same CSS size at
   * each height. */
  height: number;
}

/** The sampler module: it holds the samplers of several scenes. */
export class SamplerModule {
  readonly #exports: SamplerExports;

  private constructor(exports: SamplerExports) {
    this.#exports = exports;
  }

  /** The module from its compiled core module (`getSamplerMemoized`). */
  static async instantiate(module: CoreModule): Promise<SamplerModule> {
    const instance = await WebAssembly.instantiate(module);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the exports of crates/aula-sampler
    return new SamplerModule(instance.exports as SamplerExports);
  }

  /** The sampler of `scene`, or an error: the scene is not of this build, or a picture of it did
   * not come with it. */
  load({ bytes, pictures }: SceneFile): SceneSampler {
    const e = this.#exports;
    stage(e, bytes);
    const handle = e.load();
    if (handle < 0) fault(problemOf(e));
    return new SceneSampler(e, handle, pictures);
  }

  /** The timeline of a saved video whose chapters have `lengths` samples, with the times of its samples `samples`. */
  timeline(lengths: readonly number[], samples: ReadonlySet<number>): SavedTimeline {
    return savedTimeline(this.#exports, lengths, samples);
  }

  /** Opens the saved video of the file `times` (`VideoTimes` of the contract), in place of the one before it. */
  openVideo(times: Uint8Array): SavedVideo {
    return new SavedVideo(this.#exports, times);
  }

  /** The commands of `caption` over a frame, in the pixels of the scene: one box in the caption band
   * and its lines. The export draws the same (crates/aula-caption). The commands
   * are a copy: they stay valid after the next call. */
  caption({ outlines, shape, size, colors, mark, height }: Caption): FrameCommands {
    const e = this.#exports;
    stage(e, outlines);
    e.caption_outlines();
    stage(e, shape);
    const length = e.caption(CAPTION_SIZE[size], CAPTION_COLORS[colors], mark ?? 0xffffffff, height);
    const geometryLength = e.caption_geometry_len();
    const words = new Uint32Array(length + geometryLength);
    words.set(new Uint32Array(e.memory.buffer, e.caption_commands_ptr(), length));
    words.set(new Uint32Array(e.memory.buffer, e.caption_geometry_ptr(), geometryLength), length);
    return {
      words,
      floats: new Float32Array(words.buffer),
      // Every path of a caption is in its geometry (path id 0): it reads no words of a scene.
      scene: 0,
      commands: 0,
      length,
      geometry: length,
      geometryLength,
    };
  }

  /** The texture of the picture file `file` at `width`×`height` pixels (at most the size of a raster file),
   * with its mip chain, level 0 first; an error when the file does not decode. It needs no scene. */
  texture(file: Uint8Array, width: number, height: number): TextureLevel[] {
    const e = this.#exports;
    stage(e, file);
    const levels = e.texture(width, height);
    if (levels < 0) fault(`a picture of the video: ${problemOf(e)}`);
    const out = Array.from({ length: levels }, (_, l): TextureLevel => {
      const w = e.level_width(l);
      const h = e.level_height(l);
      const pixels = new Uint8ClampedArray(w * h * 4);
      pixels.set(new Uint8ClampedArray(e.memory.buffer, e.level_ptr(l), w * h * 4));
      return { width: w, height: h, pixels };
    });
    e.texture_free();
    return out;
  }

  /** The level of a draw of a texture whose level 0 is `width`×`height` pixels, for a picture of
   * `ownWidth`×`ownHeight` pixels with the transform `a b c d` (the pixels of the picture to the
   * pixels of the canvas), and `levels` levels: the whole part is the level, and the rest is the
   * share of the next level to blend with it (crates/aula-texture, as the export). */
  pick(
    width: number,
    height: number,
    ownWidth: number,
    ownHeight: number,
    a: number,
    b: number,
    c: number,
    d: number,
    levels: number,
  ): number {
    return this.#exports.pick(width, height, ownWidth, ownHeight, a, b, c, d, levels);
  }
}

/** The sampler of one scene. `[Symbol.dispose]` is `release`: `using` frees the sampler at the end
 * of the scope, also after an error. */
export class SceneSampler implements Disposable {
  readonly #exports: SamplerExports;
  readonly #handle: number;
  /** The file of each picture of the scene. */
  readonly #pictures: Uint8Array[];
  /** The header of the scene. */
  readonly info: SceneInfo;
  readonly #frame: FrameCommands = {
    words: new Uint32Array(0),
    floats: new Float32Array(0),
    scene: 0,
    commands: 0,
    length: 0,
    geometry: 0,
    geometryLength: 0,
  };

  /** @internal Made by `SamplerModule.load`. */
  constructor(exports: SamplerExports, handle: number, pictures: readonly ScenePicture[]) {
    this.#exports = exports;
    this.#handle = handle;
    const e = exports;
    this.#pictures = Array.from({ length: e.pictures(handle) }, (_, i) => {
      const hash = new Uint8Array(e.memory.buffer, e.picture_hash_ptr(handle, i), 32);
      const name = Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
      const file = pictures.find((picture) => picture.name === name);
      return file?.bytes ?? fault(`the picture ${name} did not come with its scene`, "report it");
    });
    this.info = {
      width: e.width(handle),
      height: e.height(handle),
      seconds: e.seconds(handle),
      background: [e.background(handle, 0), e.background(handle, 1), e.background(handle, 2)],
      pictures: Array.from({ length: e.pictures(handle) }, (_, i) => ({
        width: e.picture_width(handle, i),
        height: e.picture_height(handle, i),
      })),
    };
  }

  /** The commands of the picture at exactly `seconds` of the chapter, with the ambient motion at its second
   * `ambientSeconds`: `seconds` at 1×, `seconds / speed` in the player at a speed, so the ambient motion keeps its 1×
   * pace. A time after the end gives the end. */
  frame(seconds: number, ambientSeconds: number): FrameCommands {
    return this.#sample(seconds, ambientSeconds, false);
  }

  /** Like `frame`, without the chrome (the card and the docked heading): the stills of an
   * article are the picture of a paragraph alone, so the web app paints them with
   * this. The player keeps `frame`. The notice of a video with one shows. */
  frameWithoutChrome(seconds: number, ambientSeconds: number): FrameCommands {
    return this.#sample(seconds, ambientSeconds, true);
  }

  /** A slide: like `frame` (with the chrome when `chrome`) scaled into the
   * frame's top part, a solid band across its bottom third, and the scene of
   * the texts `text` at `textSeconds` in the band — the paragraph text with no shadow in the same frame, at the ambient motion
   * taken farther from rest for the text ([`TEXT_DEPTH`] of the sampler: parallax). The text
   * scene centres its text; the sampler moves it into the band. With `text` null, the frame
   * of this scene alone, unscaled and without a band. */
  slide(
    seconds: number,
    ambientSeconds: number,
    chrome: boolean,
    text: SceneSampler | null | undefined,
    textSeconds: number,
  ): FrameCommands {
    const e = this.#exports;
    const f = this.#frame;
    const handle = text == null ? 0xffffffff : text.#handle;
    f.length = e.slide(this.#handle, handle, textSeconds, seconds, ambientSeconds, chrome ? 1 : 0);
    const buffer = e.memory.buffer;
    if (f.words.buffer !== buffer) {
      f.words = new Uint32Array(buffer);
      f.floats = new Float32Array(buffer);
    }
    f.scene = e.words_ptr(this.#handle) >>> 2;
    f.commands = e.commands_ptr(this.#handle) >>> 2;
    f.geometry = e.geometry_ptr(this.#handle) >>> 2;
    f.geometryLength = e.geometry_len(this.#handle);
    return f;
  }

  /** The commands of the picture at `seconds`, without the chrome when `withoutChrome`. */
  #sample(seconds: number, ambientSeconds: number, withoutChrome: boolean): FrameCommands {
    const e = this.#exports;
    const f = this.#frame;
    f.length = withoutChrome
      ? e.frame_without_chrome(this.#handle, seconds, ambientSeconds)
      : e.frame(this.#handle, seconds, ambientSeconds);
    const buffer = e.memory.buffer;
    if (f.words.buffer !== buffer) {
      f.words = new Uint32Array(buffer);
      f.floats = new Float32Array(buffer);
    }
    f.scene = e.words_ptr(this.#handle) >>> 2;
    f.commands = e.commands_ptr(this.#handle) >>> 2;
    f.geometry = e.geometry_ptr(this.#handle) >>> 2;
    f.geometryLength = e.geometry_len(this.#handle);
    return f;
  }

  /** The plan of the texture of each picture for an output of `scale` pixels for each pixel of
   * the scene: the largest size of the picture on screen in the chapter, at most 8192 pixels a
   * side; null for a picture that never shows (crates/aula-texture, as the export). */
  plan(scale: number): (TexturePlan | null | undefined)[] {
    const e = this.#exports;
    const count = e.plan(this.#handle, scale);
    return Array.from({ length: count }, (_, i) => {
      const size = e.planned(i);
      return size === 0 ? null : { width: size & 0xffff, height: size >>> 16 };
    });
  }

  /** The bytes of the file of picture `i`, for `SamplerModule.texture`. */
  picture(i: number): Uint8Array {
    return this.#pictures[i] ?? fault(`the scene has no picture ${String(i)}`, "report it");
  }

  /** Frees the sampler. */
  release(): void {
    this.#exports.release(this.#handle);
  }

  [Symbol.dispose](): void {
    this.release();
  }
}

/** The sampler module of the run: made one time, on the first call (`assets.wasm`). */
export function getSamplerMemoized(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
): Promise<SamplerModule> {
  return once(capabilities, "sampler", async () => SamplerModule.instantiate(await capabilities.assets.wasm(SAMPLER)));
}
