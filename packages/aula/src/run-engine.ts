// The global of the open run, private to `@beff/aula` (ADR 08). The constructors of the
// authoring API are sync (ADR 08), so they cannot await the engine: `m.*` and the chapter code
// that it runs read the open run here. Every other package gets the engine from its capabilities
// bag (`getEngineMemoized` or `getEngine` of `aula-engine`).
import type { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  type EngineClient,
  type HighlightCapability,
  type NarrationLanguage,
  fault,
  getEngine,
  getEngineMemoized,
  getTexMemoized,
  type RunStorageCapability,
  type TexCapability,
  type TexClient,
} from "aula-engine";

/** The capabilities of the entry that opens an aula run. */
export type RunCapabilities = Capabilities<
  AssetsCapability | HighlightCapability | RunStorageCapability | TexCapability
>;

/** One pass over the code of a chapter or of a thumbnail. */
interface Pass {
  /** The numbers of `randomColor` (seed 0): each pass has its own, so a chapter gets the same colours with and without
   * the other chapters. */
  readonly random: SeededRandom;
  /** The numbers of `shuffle` (`SHUFFLE_SEED`), its own for the same reason. */
  readonly shuffle: SeededRandom;
}

/** The seed of the numbers of `shuffle`. */
const SHUFFLE_SEED = 0x6d2b79f5;

/** The open run: its bag, its engine, the pass that runs now, how many `videoRun` calls hold it, and the numbers of `randomColor` and `shuffle` outside a pass. */
interface OpenRun {
  readonly capabilities: RunCapabilities;
  readonly engine: ReturnType<typeof getEngine>;
  pass: Pass | undefined | null;
  open: number;
  readonly random: SeededRandom;
  readonly shuffle: SeededRandom;
}

let run: OpenRun | undefined | null;

const OUTSIDE_HINT = "call it in the code of a chapter, which aula runs";

/** Opens an aula run on the engine of `capabilities` (it awaits
 * it before it opens): the authoring API (`m.*`) and the run functions (`readChapter`,
 * `checkChapter`, `renderChapter`, …) work only while it is open. Close it with
 * `await using run = await videoRun(capabilities)`. A run inside a run of the same engine is
 * permitted; a run of another engine while one is open is a fault. */
export async function videoRun(capabilities: RunCapabilities): Promise<AsyncDisposable> {
  const given = await getEngineMemoized(capabilities);
  if (run != null && run.engine !== given) {
    fault("an aula run started with a second engine while a run of another engine is open", "report it");
  }
  run ??= {
    // diy-ignore-next-line -- the open run stores the bag of its entry for the authoring API
    capabilities,
    engine: given,
    pass: null,
    open: 0,
    random: new SeededRandom(0),
    shuffle: new SeededRandom(SHUFFLE_SEED),
  };
  const opened = run;
  opened.open += 1;
  let closed = false;
  return {
    [Symbol.asyncDispose]: () => {
      if (!closed) {
        closed = true;
        opened.open -= 1;
        if (opened.open === 0) run = null;
      }
      return Promise.resolve();
    },
  };
}

/** The open run. */
export const currentRun = (): OpenRun => run ?? fault("the authoring API (m.*) ran outside an aula run", OUTSIDE_HINT);

/** The engine client of the open run. */
export const currentEngine = (): EngineClient => currentRun().engine;

/** The functions of the engine of the open run. */
export const engine = (): EngineClient["engine"] => currentEngine().engine;

/** Keeps `f`, a callback, for the engine of the open run: its id. */
export const register = (f: (...args: never[]) => unknown): number => currentEngine().register(f);

/** The default voice of `language`. */
export const runDefaultVoice = (language: NarrationLanguage): string => currentEngine().site.defaultVoice(language);

/** The MathJax client of the open run: the first formula loads it. */
export const runTex = (): TexClient => getTexMemoized(currentRun().capabilities);

/** Opens a pass: the code that runs until the end of the scope (`using`) is its code. */
export function openPass(): Pass & Disposable {
  const open = currentRun();
  const pass = {
    random: new SeededRandom(0),
    shuffle: new SeededRandom(SHUFFLE_SEED),
    [Symbol.dispose]: () => {
      open.pass = null;
    },
  };
  open.pass = pass;
  return pass;
}

/** The next number of `randomColor` in the pass that runs now, from 0 to 1. */
export function runRandom(): number {
  const open = currentRun();
  return (open.pass ?? open).random.next();
}

/** The next random order of `count` items of `shuffle` in the pass that runs now. */
export function runShuffled(count: number): Uint32Array {
  const open = currentRun();
  return (open.pass ?? open).shuffle.shuffled(count);
}

/** A generator of numbers from 0 to 1 from `seed`: the engine's one generator (mulberry32), so
 * the same seed gives the same numbers in each run. It works while a run is open. */
export class SeededRandom {
  #state: number;
  constructor(seed: number) {
    this.#state = seed >>> 0;
  }
  /** The next number, from 0 to 1 (below 1). */
  next(): number {
    const [state, x] = engine().random(this.#state);
    this.#state = state;
    return x;
  }
  /** The numbers from 0 to `count - 1` in a random order. */
  shuffled(count: number): Uint32Array {
    const [state, order] = engine().shuffled(count, this.#state);
    this.#state = state;
    return order;
  }
}
