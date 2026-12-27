// The numbers of the scene format that the tests read (#1650, #1864), from the engine's generated
// constants: the flags of a layer and the kinds of its segments.
// `sceneOf` gives what the scene of some plays has, and how far its picture is from the plays.
import * as engineConstants from "aula-engine";
import {
  FPS,
  estimateNarration,
  type FrameCommands,
  getSamplerMemoized,
  type Host,
  readScene,
  type SceneFile,
} from "aula-engine";
import { pageEngine } from "aula-engine/test";

import {
  AulaChapter,
  AulaThumbnail,
  AulaVideo,
  m,
  paragraph,
  readChapter,
  renderChapter,
  say,
  show,
} from "../src/index.ts";
import { lazy, resolvedVideo } from "./test-inputs.ts";

export const { LAYER, KIND } = engineConstants;
const { OP, OP_WORDS } = engineConstants;

/** The points of the outline at word `at` of `words`/`floats`. */
export function outlinePoints(words: Uint32Array, floats: Float32Array, at: number): [number, number][] {
  const out: [number, number][] = [];
  let i = at + 1;
  for (let p = 0; p < (words[at] ?? 0); p++) {
    const points = words[i] ?? 0;
    i += 2;
    for (let k = 0; k < points; k++) out.push([floats[i + 2 * k] ?? 0, floats[i + 2 * k + 1] ?? 0]);
    i += 2 * points;
  }
  return out;
}

/** The place of each point of `frame`, in pixels: of each outline, and of each picture file (its transform). */
function places(frame: FrameCommands): number[] {
  const { words, floats } = frame;
  const out: number[] = [];
  let i = frame.commands;
  while (i < frame.commands + frame.length) {
    const op = words[i];
    if (op === OP.PICTURE) {
      out.push(...floats.subarray(i + 2, i + 8));
      i += OP_WORDS.PICTURE;
    } else if (op === OP.CLEAR) i += OP_WORDS.CLEAR;
    else if (op === OP.UNCLIP) i += OP_WORDS.UNCLIP;
    else if (op === OP.LIGHT) i += OP_WORDS.LIGHT;
    else if (op === OP.FOCUS) i += OP_WORDS.FOCUS;
    else {
      const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = floats.subarray(i + 3, i + 9);
      const outlines = words[i + 1] === 0 ? frame.geometry : frame.scene;
      for (const [x, y] of outlinePoints(words, floats, outlines + (words[i + 2] ?? 0)))
        out.push(a * x + c * y + e, b * x + d * y + f);
      if (op === OP.CLIP) i += OP_WORDS.CLIP;
      else if (op === OP.AREA) i += OP_WORDS.AREA;
      else i += op === OP.FILL ? OP_WORDS.FILL : OP_WORDS.STROKE;
    }
  }
  return out;
}

/** The effects of a frame: the names of all its commands, the strength of the light, the size of the blur, and of each area the middle and the width in
 * pixels, the soft edge and the share. */
export interface LightAt {
  ops: string[];
  strength: number;
  blur: number;
  areas: { x: number; width: number; softEdge: number; share: number }[];
}

function lightAt(frame: FrameCommands): LightAt {
  const { words, floats } = frame;
  const names = new Map<number, string>(Object.entries(OP).map(([name, op]) => [op, name]));
  const size = new Map(Object.entries(OP_WORDS));
  const out: LightAt = { ops: [], strength: 0, blur: 0, areas: [] };
  let i = frame.commands;
  while (i < frame.commands + frame.length) {
    const name = names.get(words[i] ?? 0) ?? "";
    out.ops.push(name);
    if (name === "LIGHT") out.strength = floats[i + 4] ?? 0;
    if (name === "FOCUS") out.blur = floats[i + 1] ?? 0;
    if (name === "AREA") {
      const outlines = words[i + 1] === 0 ? frame.geometry : frame.scene;
      const xs = outlinePoints(words, floats, outlines + (words[i + 2] ?? 0)).map(
        ([x, y]) => (floats[i + 3] ?? 0) * x + (floats[i + 5] ?? 0) * y + (floats[i + 7] ?? 0),
      );
      const [low, high] = [Math.min(...xs), Math.max(...xs)];
      out.areas.push({
        x: (low + high) / 2,
        width: high - low,
        softEdge: floats[i + 9] ?? 0,
        share: floats[i + 10] ?? 0,
      });
    }
    i += size.get(name) ?? 1;
  }
  return out;
}

/** The timeline of a chapter in which no play is. */
const timeline = () => [paragraph({}, {}), say`A shape moves.`, show`nothing``50%`(() => undefined)];

/** The most that a point of a shape that code draws again can be from the shape that the code drew, in pixels: 0.1, and
 * the scene rounds. */
export const KEY_ERROR = 0.102;

/** What the engine stores for the plays of `move`, which draw alone on the screen: `kinds` has each kind of segment
 * of the scene one time, and `error` is the largest distance, in pixels, between a point of a frame of the scene and
 * the same point of a recording that stores each step. `halfway` is the largest distance, in pixels, between a point
 * at half a frame and the middle of the same point at the two frames around it. A shape that code draws again has the kind `KEYS`: `keys` has
 * the key shapes of each such segment. `lights` has the light of each frame, and `bytes` is
 * the size of the scene. */
export async function sceneOf(
  move: (s: m.Scene) => void,
  host?: Host | null | undefined,
): Promise<{
  kinds: string[];
  keys: { at: number; step: boolean }[][];
  error: number;
  halfway: number;
  lights: LightAt[];
  bytes: number;
}> {
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "move",
      music: false,
      title: say`Move`,
      // The plays of a card keep their run times, so each frame of the screen is a frame of the recording.
      theme: { picture: { card: move } },
      chapters: [
        lazy(AulaChapter({ id: "move", heading: say`Move`, metaphor: "a move", ambientMotion: "off", timeline })),
      ],
    }),
  );
  const read = readChapter(project, 1, {});
  if (read.value == null) throw new Error("the chapter did not read");
  const engine = await pageEngine();
  const narration = estimateNarration(engine, project, [read.value], 1);
  const scene = (oracle: boolean): SceneFile => {
    const run = renderChapter(project, 1, { narration, oracle, ...(host == null ? {} : { host }) });
    if (run.value?.scene == null) throw new Error(run.diagnostics.map((d) => d.message).join("\n"));
    return run.value.scene;
  };
  const module = await getSamplerMemoized(engine);
  const file = scene(false);
  using stored = module.load(file);
  using recorded = module.load(scene(true));
  let error = 0;
  let halfway = 0;
  let last: number[] = [];
  const lights: LightAt[] = [];
  for (let k = 0; k < Math.round(stored.info.seconds * FPS); k++) {
    // The next frame writes over the memory of this one, so each list is made before the next frame.
    const seen = places(stored.frame(k / FPS, k / FPS));
    const right = places(recorded.frame(k / FPS, k / FPS));
    if (seen.length !== right.length) throw new Error(`frame ${String(k)} has other shapes`);
    seen.forEach((v, i) => (error = Math.max(error, Math.abs(v - (right[i] ?? 0)))));
    const between = k === 0 ? [] : places(stored.frame((k - 0.5) / FPS, (k - 0.5) / FPS));
    if (between.length === seen.length && between.length === last.length)
      between.forEach((v, i) => (halfway = Math.max(halfway, Math.abs(v - (seen[i] ?? 0) / 2 - (last[i] ?? 0) / 2))));
    last = seen;
    lights.push(lightAt(stored.frame(k / FPS, k / FPS)));
  }
  const segments = readScene(engine, file).layers.flatMap((l) => l.segments);
  const kinds = Object.entries(KIND).flatMap(([name, kind]) => (segments.some((s) => s.kind === kind) ? [name] : []));
  return {
    kinds,
    keys: segments.flatMap((s) => (s.kind === KIND.KEYS ? [s.keys] : [])),
    error,
    halfway,
    lights,
    bytes: file.bytes.length,
  };
}
