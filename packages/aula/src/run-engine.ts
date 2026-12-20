// The global of the open run, private to `@beff/aula` (ADR 18). The constructors of the
// authoring API are sync (ADR 08), so they cannot await the engine: `m.*` and the chapter code
// that it runs read the open run here. Every other package gets the engine from its capabilities
// bag (`getEngineMemoized` or `getEngine` of `aula-engine`).
import type { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  type EngineClient,
  type NarrationCatalog,
  type NarrationLanguage,
  fault,
  getEngine,
  getEngineMemoized,
  getLexiconMemoized,
  type LexiconOf,
  once,
  type ProjectLexicon,
  type RunStorageCapability,
  type TexCapability,
  type TexClient,
} from "aula-engine";

/** The capabilities of the entry that opens an aula run. */
export type RunCapabilities = Capabilities<AssetsCapability | RunStorageCapability | TexCapability>;

/** The open run: its bag, its engine, its MathJax, its project lexicons, how many `videoRun`
 * calls hold it, and the numbers of `randomColor` (seed 0). */
interface OpenRun {
  readonly capabilities: RunCapabilities;
  readonly engine: ReturnType<typeof getEngine>;
  readonly tex: () => TexClient;
  readonly lexicon: (video: LexiconOf) => ProjectLexicon;
  open: number;
  readonly random: () => number;
}

let run: OpenRun | undefined | null;

/** The catalog of the last run opened, or undefined before one. */
let catalog: NarrationCatalog | null | undefined;

const OUTSIDE_HINT =
  "open a run first: await using run = await videoRun(capabilities); a test takes await nodeEngine() of @beff/aula/node";

/** Opens an aula run on the engine and the MathJax of `capabilities` (it awaits an `async`
 * MathJax before it opens): the authoring API (`m.*`) and the run functions (`readChapter`,
 * `checkChapter`, `renderChapter`, …) work only while it is open. Close it with
 * `await using run = await videoRun(capabilities)`. A run inside a run of the same engine is
 * permitted; a run of another engine while one is open is a fault. */
export async function videoRun(capabilities: RunCapabilities): Promise<AsyncDisposable> {
  const given = await getEngineMemoized(capabilities);
  if (run != null && run.engine !== given) {
    fault("an aula run started with a second engine while a run of another engine is open", "report it");
  }
  const tex =
    "sync" in capabilities.tex
      ? texOnce(capabilities, () => {
          if (!("sync" in capabilities.tex)) fault("the MathJax of the run is async", "report it");
          return capabilities.tex.sync(capabilities);
        })
      : constant(
          await once(capabilities, "tex", async () => {
            if ("sync" in capabilities.tex) fault("the MathJax of the run is sync", "report it");
            return capabilities.tex.async(capabilities);
          }),
        );
  run ??= {
    // diy-ignore-next-line -- the open run stores the bag of its entry for the authoring API
    capabilities,
    engine: given,
    tex,
    lexicon: (video) => getLexiconMemoized(capabilities, video),
    open: 0,
    random: seededRandom(0),
  };
  catalog = given.site.catalog();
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
export const currentRun = (): OpenRun => run ?? fault("the authoring API (m.*) ran outside an aula run", OUTSIDE_HINT);

/** The engine client of the open run. */
export const currentEngine = (): EngineClient => currentRun().engine;

/** The functions of the engine of the open run. */
export const engine = (): EngineClient["engine"] => currentEngine().engine;

/** The default voice of `language` in the catalog of the last run opened (English before a
 * language is given), or undefined before a run and for a language that the catalog does not have. */
export const runDefaultVoice = (language?: NarrationLanguage | null | undefined): string | null | undefined => {
  const rows = catalog?.languages ?? [];
  if (language == null) return rows[0]?.defaultVoice;
  return rows.find((row) => row.language === language)?.defaultVoice;
};

/** The project lexicon of `video` in the open run (`getLexiconMemoized`). */
export const runLexicon = (video: LexiconOf): ProjectLexicon => currentRun().lexicon(video);

/** The MathJax client of the open run: the first call may load MathJax. */
export const runTex = (): TexClient => currentRun().tex();

/** The next number of `randomColor` in the open run, from 0 to 1. */
export const runRandom = (): number => currentRun().random();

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
