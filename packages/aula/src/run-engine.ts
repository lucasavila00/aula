// The engine of a run. The constructors of the authoring API are sync (ADR 08), so they cannot
// await `getEngineMemoized(capabilities)`: they read the engine of the open run here, as React's hooks read the
// dispatcher of the renderer. The first formula calls the `tex` of the run here too, the passes of a
// chapter borrow the project lexicon of the run here, and the run holds the state of
// `randomColor`, so each run starts it from its seed. Only `videoRun` opens a run, and no other
// package sees this value.
import type { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  getEngineMemoized,
  type EngineClient,
  fault,
  type Lexicon,
  lexiconEntries,
  type NarrationLanguage,
  type ProjectLexicon,
  type RunStorageCapability,
  type TexCapability,
  type TexClient,
  once,
} from "aula-engine";

/** What the lexicon of a run is made from: the language of a video and its lexicon. */
interface LexiconOf {
  readonly language: NarrationLanguage;
  readonly theme: { readonly narration: { readonly lexicon: Lexicon } };
}

/** The open run: its engine, its MathJax, its project lexicons, how many `videoRun` calls hold
 * it, and the numbers of `randomColor` (seed 0). */
interface OpenRun {
  readonly engine: EngineClient;
  readonly tex: () => TexClient;
  readonly lexicon: (video: LexiconOf) => ProjectLexicon;
  open: number;
  readonly random: () => number;
}

let run: OpenRun | undefined | null;

/** The default voice of the open run's catalog, once a run has opened: the narrator of `m.theme`
 * before a run lives in its getter it has no catalog to read. */
let defaultVoice: string | null | undefined;

const OUTSIDE_HINT =
  "open a run first: await using run = await videoRun(capabilities); a test takes await nodeEngine() of @beff/aula/node";

/** Opens an aula run on the engine and the MathJax of `capabilities` (it awaits an `async`
 * MathJax before it opens): the authoring API (`m.*`) and the run functions (`readChapter`,
 * `checkChapter`, `renderChapter`, …) work only while it is open. Close it with `await using run = await videoRun(capabilities)`. A run inside a run of the
 * same engine is permitted; a run of another engine while one is open is a fault. */
export async function videoRun(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability | TexCapability>,
): Promise<AsyncDisposable> {
  const given = await getEngineMemoized(capabilities);
  if (run != null && run.engine !== given) {
    fault("an aula run started with a second engine while a run of another engine is open", "report it");
  }
  const tex =
    "sync" in capabilities.tex
      ? texOnce(capabilities, capabilities.tex.sync)
      : constant(await once(capabilities, "tex", capabilities.tex.async));
  run ??= {
    engine: given,
    tex,
    lexicon: (video) => getLexiconMemoized(capabilities, video),
    open: 0,
    random: seededRandom(0),
  };
  defaultVoice = given.site.catalog().defaultVoice;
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

/** The project lexicon of `video` in the engine of the open run: made one time for its language
 * and its entries, and kept in `runStorage`. The text pass, the order pass and the render pass of
 * each chapter borrow this one lexicon. */
export function getLexiconMemoized(capabilities: Capabilities<RunStorageCapability>, video: LexiconOf): ProjectLexicon {
  const entries = lexiconEntries(video.theme.narration.lexicon);
  return once(capabilities, `lexicon:${video.language}:${JSON.stringify(entries)}`, () =>
    engine().ProjectLexicon.of(video.language, entries),
  );
}

/** The sync MathJax client of `load`, loaded at its first call and kept in `runStorage`. */
const texOnce =
  (capabilities: Capabilities<RunStorageCapability>, load: () => TexClient): (() => TexClient) =>
  () =>
    once(capabilities, "tex", load);

const constant =
  <T>(value: T): (() => T) =>
  () =>
    value;

/** The open run. */
const openRun = (): OpenRun => run ?? fault("the authoring API (m.*) ran outside an aula run", OUTSIDE_HINT);

/** The engine client of the open run. */
export const runEngine = (): EngineClient => openRun().engine;

/** The default voice of the catalog of the last run opened, or undefined before one. */
export const runDefaultVoice = (): string | null | undefined => defaultVoice;

/** The project lexicon of `video` in the open run (`getLexiconMemoized`). */
export const runLexicon = (video: LexiconOf): ProjectLexicon => openRun().lexicon(video);

/** The MathJax client of the open run: the first call may load MathJax. */
export const runTex = (): TexClient => openRun().tex();

/** The functions of the engine of the open run. */
export const engine = (): EngineClient["engine"] => runEngine().engine;

/** The next number of `randomColor` in the open run, from 0 to 1. */
export const runRandom = (): number => openRun().random();

/** A generator of numbers from 0 to 1 from `seed`: the engine's one generator (mulberry32), so
 * the same seed gives the same numbers in each run. It works while a run is open. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    const [next, x] = engine().random(state);
    state = next;
    return x;
  };
}
