// The scene of a chapter (crates/aula-scene) in TypeScript: its header and pictures, read from
// its bytes, and the sampler of frame k, which runs in a small core wasm module
// (crates/aula-sampler, built to generated/sampler.wasm by scripts/engine-build.ts). The render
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
// the scene (`SceneInfo.words`), and it is the same on each frame that shows it. Id 0 is an
// outline between two outlines, at that word of the frame's geometry. An outline is the number of
// paths, then for each path the number of points, 1 when it is closed, and the points (x, y): the
// start, then the two handles and the end of each cubic. The transform places the outline.

import { fault } from "./errors.ts";

/** The ops of the commands. */
export const OP = { CLEAR: 0, FILL: 1, STROKE: 2, PICTURE: 3 } as const;

/** One picture of a scene: its file, by MIME type, and its size in pixels. */
interface ScenePicture {
  mime: string;
  width: number;
  height: number;
  bytes: Uint8Array;
}

/** What a painter needs of a scene, read from its bytes. */
export interface SceneInfo {
  width: number;
  height: number;
  /** Output frames: one more than the last. */
  frames: number;
  /** The colour behind everything: red, green, blue, each 0..=1. */
  background: [number, number, number];
  /** The words of the scene: its outlines, the data of its segments and the values of its keys. */
  words: Uint32Array;
  /** The same words, as numbers. */
  floats: Float32Array;
  /** The word where each outline of the scene starts. */
  outlines: Uint32Array;
  pictures: ScenePicture[];
}

const MAGIC = 0x534c5541; // "AULS", little-endian
/** The bytes of the header: 30 words (crates/aula-scene/src/binary.rs). */
const HEADER = 120;
const MIMES = ["image/png", "image/png", "image/jpeg", "image/webp", "image/gif", "image/svg+xml"];

/** The header and the pictures of the scene `bytes`. The words are views of `bytes` (no copy)
 * when their offset in its buffer is a multiple of 4. */
export function sceneInfo(bytes: Uint8Array): SceneInfo {
  if (bytes.byteLength < HEADER) fault("the scene is shorter than its header");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const head = (k: number) => view.getUint32(4 * k, true);
  if (head(0) !== MAGIC) fault("the bytes are not an aula scene");
  const at = (k: number) => head(19 + k);
  const count = head(12);
  // The sections start at multiples of 8: one copy aligns them all.
  const aligned = (bytes.byteOffset + at(4)) % 4 === 0 ? bytes : bytes.slice();
  const base = aligned === bytes ? bytes.byteOffset : 0;
  const words = new Uint32Array(aligned.buffer, base + at(4), count);
  const floats = new Float32Array(aligned.buffer, base + at(4), count);
  const outlines = new Uint32Array(aligned.buffer, base + at(8), head(16));
  const pictures: ScenePicture[] = [];
  for (let i = 0; i < head(10); i++) {
    const p = at(2) + 24 * i;
    const start = at(5) + view.getUint32(p + 12, true);
    pictures.push({
      mime: MIMES[view.getUint32(p, true)] ?? "image/png",
      width: view.getUint32(p + 4, true),
      height: view.getUint32(p + 8, true),
      bytes: bytes.subarray(start, start + view.getUint32(p + 16, true)),
    });
  }
  return {
    width: head(2),
    height: head(3),
    frames: head(4),
    background: [view.getFloat32(20, true), view.getFloat32(24, true), view.getFloat32(28, true)],
    words,
    floats,
    outlines,
    pictures,
  };
}

/** The exports of crates/aula-sampler. */
interface SamplerExports {
  memory: { buffer: ArrayBuffer };
  stage(len: number): number;
  load(): number;
  error_ptr(): number;
  error_len(): number;
  release(handle: number): void;
  frame_at(handle: number, seconds: number): number;
  frame(handle: number, k: number, camera: number): number;
  frame_without_chrome(handle: number, k: number, camera: number): number;
  slide(handle: number, text: number, k: number, camera: number, chrome: number): number;
  commands_ptr(handle: number): number;
  geometry_ptr(handle: number): number;
  geometry_len(handle: number): number;
  plan(handle: number, scale: number): number;
  planned(i: number): number;
  texture(handle: number, i: number, width: number, height: number): number;
  level_ptr(l: number): number;
  level_width(l: number): number;
  level_height(l: number): number;
  texture_free(): void;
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
  ): number;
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
 * WebAssembly types, and it runs in Node and in the browser). */
declare const WebAssembly: {
  instantiate(bytes: Uint8Array | ArrayBuffer): Promise<{ instance: { exports: unknown } }>;
};

/** The core module of the sampler. A bundler finds the file by this URL. */
const SAMPLER_URL = new URL("./generated/sampler.wasm", import.meta.url);

/** The commands of one frame, in the memory of the sampler. `words` and `floats` are views of all
 * of its memory; the commands and the geometry are word offsets in them. The object and its views
 * are the same from frame to frame (no allocation in play) and valid until the next call. */
export interface FrameCommands {
  words: Uint32Array;
  floats: Float32Array;
  /** The word where the commands start, and their number of words. */
  commands: number;
  length: number;
  /** The word where the outlines between keys start, and their number of words. */
  geometry: number;
  geometryLength: number;
}

/** The sampler module: it holds the samplers of several scenes. */
export class SamplerModule {
  readonly #exports: SamplerExports;

  private constructor(exports: SamplerExports) {
    this.#exports = exports;
  }

  /** The module from its bytes (`SAMPLER_URL`). */
  static async instantiate(bytes: Uint8Array | ArrayBuffer): Promise<SamplerModule> {
    const { instance } = await WebAssembly.instantiate(bytes);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the exports of crates/aula-sampler
    return new SamplerModule(instance.exports as SamplerExports);
  }

  /** The sampler of the scene `bytes`, or an error: the scene is not of this build. */
  load(bytes: Uint8Array): SceneSampler {
    const e = this.#exports;
    const at = e.stage(bytes.byteLength);
    new Uint8Array(e.memory.buffer, at, bytes.byteLength).set(bytes);
    const handle = e.load();
    if (handle < 0) {
      const message = new TextDecoder().decode(new Uint8Array(e.memory.buffer, e.error_ptr(), e.error_len()));
      fault(message);
    }
    return new SceneSampler(e, handle);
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
  readonly #frame: FrameCommands = {
    words: new Uint32Array(0),
    floats: new Float32Array(0),
    commands: 0,
    length: 0,
    geometry: 0,
    geometryLength: 0,
  };

  /** @internal Made by `SamplerModule.load`. */
  constructor(exports: SamplerExports, handle: number) {
    this.#exports = exports;
    this.#handle = handle;
  }

  /** The frame of the scene at `seconds` of its chapter (`frame_at` of crates/aula-sampler): the
   * nearest one, from 0 to the last. The player gives seconds; only the sampler converts them. */
  frameAt(seconds: number): number {
    return this.#exports.frame_at(this.#handle, seconds);
  }

  /** The commands of output frame `k` (60 a second), with the camera at output frame `camera`:
   * `k` at 1×, `k / speed` in the player at a speed, so the camera keeps its 1× pace. */
  frame(k: number, camera: number): FrameCommands {
    return this.#sample(k, camera, false);
  }

  /** Like `frame`, without the chrome (the card and the docked heading): the stills of an
   * article are the picture of a paragraph alone, so the web app paints them with
   * this. The player keeps `frame`. The notice of a video with one shows. */
  frameWithoutChrome(k: number, camera: number): FrameCommands {
    return this.#sample(k, camera, true);
  }

  /** A slide: like `frame` (with the chrome when `chrome`) scaled into the
   * frame's top part, a solid band across its bottom third, and frame 0 of the text scene
   * `text` in the band — the paragraph text with no shadow in the same frame, at the camera
   * taken farther from rest for the text ([`TEXT_DEPTH`] of the sampler: parallax). The text
   * scene centres its text; the sampler moves it into the band. With `text` null, the frame
   * of this scene alone, unscaled and without a band. */
  slide(k: number, camera: number, chrome: boolean, text: SceneSampler | null | undefined): FrameCommands {
    const e = this.#exports;
    const f = this.#frame;
    f.length = e.slide(this.#handle, text == null ? 0xffffffff : text.#handle, k, camera, chrome ? 1 : 0);
    const buffer = e.memory.buffer;
    if (f.words.buffer !== buffer) {
      f.words = new Uint32Array(buffer);
      f.floats = new Float32Array(buffer);
    }
    f.commands = e.commands_ptr(this.#handle) >>> 2;
    f.geometry = e.geometry_ptr(this.#handle) >>> 2;
    f.geometryLength = e.geometry_len(this.#handle);
    return f;
  }

  /** The commands of output frame `k`, without the chrome when `withoutChrome`. */
  #sample(k: number, camera: number, withoutChrome: boolean): FrameCommands {
    const e = this.#exports;
    const f = this.#frame;
    f.length = withoutChrome ? e.frame_without_chrome(this.#handle, k, camera) : e.frame(this.#handle, k, camera);
    const buffer = e.memory.buffer;
    if (f.words.buffer !== buffer) {
      f.words = new Uint32Array(buffer);
      f.floats = new Float32Array(buffer);
    }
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

  /** The texture of picture `i` at `width`×`height` pixels (at most the size of a raster file),
   * with its mip chain, level 0 first; an error when the file does not decode. */
  texture(i: number, width: number, height: number): TextureLevel[] {
    const e = this.#exports;
    const levels = e.texture(this.#handle, i, width, height);
    if (levels < 0) {
      fault(new TextDecoder().decode(new Uint8Array(e.memory.buffer, e.error_ptr(), e.error_len())));
    }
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

  /** Frees the sampler. */
  release(): void {
    this.#exports.release(this.#handle);
  }

  [Symbol.dispose](): void {
    this.release();
  }
}

/** The bytes of the sampler module: a file in Node, else a download. */
async function samplerBytes(url: URL): Promise<Uint8Array> {
  if (url.protocol === "file:") {
    const { readFile } = await import("node:fs/promises");
    return readFile(url);
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url.href}: HTTP ${String(response.status)}`);
  return new Uint8Array(await response.arrayBuffer());
}

/** The sampler module, loaded from `SAMPLER_URL`. */
export async function loadSampler(): Promise<SamplerModule> {
  return SamplerModule.instantiate(await samplerBytes(SAMPLER_URL));
}

/** The tracks of a `RAW` segment, by their place in its data. */
export const SLOT = {
  OUTLINE: 0,
  POSITION: 1,
  SCALE: 2,
  FILL_COLOR: 3,
  ROTATION: 3,
  FILL_OPACITY: 4,
  OPACITY: 4,
  STROKE_COLOR: 5,
  STROKE_OPACITY: 6,
  STROKE_WIDTH: 7,
  MORPH: 8,
} as const;

/** The flags of a layer (`CHROME`, `PICTURE`, `NOTICE`) and of a `RAW` segment (`FILL`, `STROKE`). */
export const LAYER = { CHROME: 1, PICTURE: 2, FILL: 4, STROKE: 8, NOTICE: 16 } as const;

/** The kinds of the segments of a layer. */
export const KIND = { HOLD: 0, TRANSFORM: 1, MORPH: 2, RAW: 3, PARTIAL: 4, BORDER_FILL: 5, ALONG: 6 } as const;

/** One key of a track: its time in output frames, a hold to the next key, and the word where its
 * value starts in the words of the scene. */
export interface SceneKey {
  time: number;
  hold: boolean;
  value: number;
}

/** One segment of a layer: it draws the layer after its time `from` (the first one also before
 * it). A segment of an animation has the paint at its start (of a `BORDER_FILL` segment, the paint
 * of the border): the fill red, green, blue and opacity, then the stroke red, green, blue, opacity
 * and width. A `RAW` segment has its
 * flags (`LAYER.FILL`, `LAYER.STROKE`) and the keys of each of its 9 tracks (`SLOT`): a key of
 * its `OUTLINE` track is an outline of the scene and the place of its first point (3 words); a
 * key of its `MORPH` track is two words: the outline `k` and the share `w` of the way to outline
 * `k + 1`. */
interface SceneSegment {
  from: number;
  kind: number;
  /** The word where its data starts. */
  data: number;
  paint: number[];
  flags: number;
  tracks: SceneKey[][];
}

/** One layer of a scene, from the bottom: the frames where it shows (`start` to before `stop`), its
 * flags (`LAYER`) and its segments in time order. A picture layer has one `RAW` segment. */
export interface SceneLayer {
  start: number;
  stop: number;
  flags: number;
  /** `cap | join << 8` of a shape, or the picture of a picture layer. */
  extra: number;
  segments: SceneSegment[];
}

/** The words of a paint: where it starts in the data of each kind of segment (`KIND`; none for
 * `RAW`). */
const PAINT_AT = [3, 13, 7, undefined, 5, 3, 8];

/** The layers of the scene `bytes`, with their segments: for checks and tests, not for play (it
 * allocates). */
export function sceneLayers(bytes: Uint8Array): SceneLayer[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const head = (k: number) => view.getUint32(4 * k, true);
  const at = (k: number) => head(19 + k);
  const word = (i: number) => view.getUint32(at(4) + 4 * i, true);
  const float = (i: number) => view.getFloat32(at(4) + 4 * i, true);
  const key = (i: number): SceneKey => {
    const k = at(3) + 16 * i;
    return {
      time: view.getFloat64(k, true),
      value: view.getUint32(k + 8, true),
      hold: view.getUint32(k + 12, true) !== 0,
    };
  };
  const segment = (i: number): SceneSegment => {
    const s = at(6) + 40 * i;
    const kind = view.getUint32(s + 8, true);
    const data = view.getUint32(s + 12, true);
    const paintAt = PAINT_AT[kind];
    const paint = paintAt == null ? [] : Array.from({ length: 9 }, (_, k) => float(data + paintAt + k));
    const tracks: SceneKey[][] = [];
    if (kind === KIND.RAW) {
      for (let t = 0; t < 9; t++) {
        const first = word(data + 1 + 2 * t);
        tracks.push(Array.from({ length: word(data + 2 + 2 * t) }, (_, k) => key(first + k)));
      }
    }
    const flags = kind === KIND.RAW ? word(data) : 0;
    return { from: view.getFloat64(s, true), kind, data, paint, flags, tracks };
  };
  const layers: SceneLayer[] = [];
  for (let i = 0; i < head(8); i++) {
    const l = at(0) + 24 * i;
    const w = (k: number) => view.getUint32(l + 4 * k, true);
    const segments = Array.from({ length: w(5) }, (_, k) => segment(w(4) + k));
    layers.push({ start: w(0), stop: w(1), flags: w(2), extra: w(3), segments });
  }
  return layers;
}
