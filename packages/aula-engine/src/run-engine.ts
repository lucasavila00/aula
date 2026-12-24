// The catalog and the lexicon of a run. The catalog is that of the engine of the run. The lexicon is the
// project lexicon of a video, made one time for its language and its entries and kept in `runStorage`.
// The text pass, the order pass and the render pass of each chapter borrow this one lexicon. The global
// of the open run is private to `@beff/aula`.
import type { Capabilities } from "@beff/diy";

import { lexiconEntries, type Lexicon } from "./lexicon.ts";
import type { AssetsCapability } from "./files.ts";
import { getEngine, getEngineMemoized } from "./load.ts";
import type { ProjectLexicon } from "./generated/interfaces/aula-engine-engine.js";
import type { NarrationCatalog, NarrationLanguage } from "./generated/site.ts";
import { once, type RunStorageCapability } from "./run-storage.ts";

/** The catalog of the engine of the run. */
export async function getCatalogMemoized(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
): Promise<NarrationCatalog> {
  return (await getEngineMemoized(capabilities)).catalog;
}

/** What the lexicon of a run is made from: the language of a video and its lexicon. */
export interface LexiconOf {
  readonly language: NarrationLanguage;
  readonly theme: { readonly narration: { readonly lexicon: Lexicon } };
}

/** The project lexicon of `video` in the engine of the run: made one time for its language and its
 * entries, and kept in `runStorage`. The text pass, the order pass and the render pass of each
 * chapter borrow this one lexicon. */
export function getLexiconMemoized(capabilities: Capabilities<RunStorageCapability>, video: LexiconOf): ProjectLexicon {
  const entries = lexiconEntries(video.theme.narration.lexicon);
  return once(capabilities, `lexicon:${video.language}:${JSON.stringify(entries)}`, () =>
    getEngine(capabilities).engine.ProjectLexicon.of(video.language, entries),
  );
}

/** The lexicon `written` of the engine of the run: each `say` of a chapter that is only drawn is its written
 * words, with no G2P. */
export const getWrittenLexiconMemoized = (capabilities: Capabilities<RunStorageCapability>): ProjectLexicon =>
  once(capabilities, "lexicon:written", () => getEngine(capabilities).engine.ProjectLexicon.written());
