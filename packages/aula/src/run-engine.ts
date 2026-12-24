// The global of the open run, private to `@beff/aula` (ADR 18). The constructors of the
// authoring API are sync (ADR 08), so they cannot await the engine: `m.*` and the chapter code
// that it runs read the open run here. Every other package gets the engine from its capabilities
// bag (`getEngineMemoized` or `getEngine` of `aula-engine`).
import type { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  type EngineClient,
  type NarrationLanguage,
  fault,
  getEngine,
  getEngineMemoized,
  getLexiconMemoized,
  getWrittenLexiconMemoized,
  getTex,
  getTexMemoized,
  type LexiconOf,
  type ProjectLexicon,
  type RunStorageCapability,
  type TexCapability,
  type TexClient,
} from "aula-engine";

/** The capabilities of the entry that opens an aula run. */
export type RunCapabilities = Capabilities<AssetsCapability | RunStorageCapability | TexCapability>;

/** The parts of a video whose code a run runs: its chapters (with the title card), and its thumbnail. */
export type VideoPart = "chapters" | "thumbnail";

/** The key of `part` of the video `id` in `OpenRun.formulas`. */
const partKey = (id: string, part: VideoPart): string => `${part}:${id}`;

/** The key of a formula that no part drew: a module made it when it loaded. */
const MODULE = "module";

/** The open run: its bag, its engine, its project lexicons, the part whose code runs now, the parts
 * that drew a formula, how many `videoRun` calls hold it, and the numbers of `randomColor` (seed 0). */
interface OpenRun {
  readonly capabilities: RunCapabilities;
  readonly engine: ReturnType<typeof getEngine>;
  readonly lexicon: (video: LexiconOf) => ProjectLexicon;
  part: string | undefined | null;
  readonly formulas: Set<string>;
  open: number;
  readonly random: () => number;
}

let run: OpenRun | undefined | null;

const OUTSIDE_HINT = "call it in the code of a chapter, which aula runs";

/** Opens an aula run on the engine and the MathJax of `capabilities` (it awaits
 * both before it opens; with `mathjax` "later", the caller loads MathJax with `getTexMemoized` before a
 * part that draws a formula): the authoring API (`m.*`) and the run functions (`readChapter`,
 * `checkChapter`, `renderChapter`, …) work only while it is open. Close it with
 * `await using run = await videoRun(capabilities)`. A run inside a run of the same engine is
 * permitted; a run of another engine while one is open is a fault. */
export async function videoRun(
  capabilities: RunCapabilities,
  mathjax?: "later" | null | undefined,
): Promise<AsyncDisposable> {
  const given = await getEngineMemoized(capabilities);
  if (run != null && run.engine !== given) {
    fault("an aula run started with a second engine while a run of another engine is open", "report it");
  }
  if (mathjax !== "later") await getTexMemoized(capabilities);
  run ??= {
    // diy-ignore-next-line -- the open run stores the bag of its entry for the authoring API
    capabilities,
    engine: given,
    lexicon: (video) => getLexiconMemoized(capabilities, video),
    part: null,
    formulas: new Set(),
    open: 0,
    random: seededRandom(0),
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

/** The default voice of `language` in the catalog of the open run. */
export const runDefaultVoice = (language: NarrationLanguage): string => currentEngine().site.defaultVoice(language);

/** The project lexicon of `video` in the open run (`getLexiconMemoized`). */
export const runLexicon = (video: LexiconOf): ProjectLexicon => currentRun().lexicon(video);

/** The lexicon of a chapter that is only drawn (`getWrittenLexiconMemoized`). */
export const writtenLexicon = (): ProjectLexicon => getWrittenLexiconMemoized(currentRun().capabilities);

/** The MathJax client of the open run, for a formula of the part whose code runs now. */
export function runTex(): TexClient {
  const { capabilities, formulas, part } = currentRun();
  formulas.add(part ?? MODULE);
  return getTex(capabilities);
}

/** Marks the code that runs until the end of the scope (`using`) as the code of `part` of the video `id`. */
export function runPart(id: string, part: VideoPart): Disposable {
  const open = currentRun();
  open.part = partKey(id, part);
  return {
    [Symbol.dispose]: () => {
      open.part = null;
    },
  };
}

/** True when the code of `part` of the video `id` drew a formula in the open run (`m.MathTex`, `m.Tex` and
 * what uses them). A formula that a module made when it loaded counts for each video. */
export function drewFormula(id: string, part: VideoPart): boolean {
  const { formulas } = currentRun();
  return formulas.has(partKey(id, part)) || formulas.has(MODULE);
}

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
