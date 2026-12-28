// The engine's pure text rules (crates/aula-script): the estimated narration of a chapter. Each takes the
// capabilities bag and reads the engine that the entry loaded; only the conversions that the
// engine's generated bindings need stay here.
import type { Capabilities } from "@beff/diy";

import { fault } from "./errors.ts";
import { type Lexicon, lexiconEntries } from "./lexicon.ts";
import { getEngine } from "./load.ts";
import type { Host } from "./run.ts";
import type { RunStorageCapability } from "./run-storage.ts";
import type { ChapterText, Location } from "./generated/interfaces/aula-engine-types.js";
import type { VideoText } from "./generated/narration.ts";
import type { NarrationLanguage } from "./generated/site.ts";
import type { Narration } from "./generated/interfaces/aula-engine-engine.js";

/** The fields of a video (`ResolvedVideo` of `@beff/aula`) that the narrator reads. */
export interface NarratedVideo {
  readonly title: string;
  /** The place of the title in `aula.json`, from the root of the tree of the modules. */
  readonly place: Location;
  readonly theme: {
    readonly narration: {
      readonly lexicon: Lexicon;
      readonly paragraphPauseSeconds: number;
      readonly sentencePauseSeconds: number;
    };
  };
}

/** The written text of `video`, whose chapters have the texts `chapters`: what the narrator makes the narration
 * script from. */
export function videoText(video: NarratedVideo, chapters: readonly ChapterText[], host: Host): VideoText {
  const { lexicon, paragraphPauseSeconds, sentencePauseSeconds } = video.theme.narration;
  const { file, line, col } = video.place;
  const place = { file: host.name(file) ?? file, line, col };
  return {
    title: { place, parts: [{ text: video.title }] },
    lexicon: { place, entries: lexiconEntries(lexicon) },
    paragraphPauseSeconds,
    sentencePauseSeconds,
    chapters: [...chapters],
  };
}

/** The estimated narration of chapter `chapter` of `project` (0 is the title card), from the written texts of its
 * chapters and with no narrator: at the rate of its language, in characters a second of that language's aula voice. For the tests. */
export function estimateNarration(
  capabilities: Capabilities<RunStorageCapability>,
  project: {
    readonly title: string;
    readonly theme: {
      readonly narration: { readonly paragraphPauseSeconds: number; readonly sentencePauseSeconds: number };
    };
    readonly language: NarrationLanguage;
  },
  texts: readonly ChapterText[],
  chapter: number,
): Narration {
  const { paragraphPauseSeconds, sentencePauseSeconds } = project.theme.narration;
  const all = getEngine(capabilities).engine.estimateNarration(
    project.language,
    project.title,
    [...texts],
    paragraphPauseSeconds,
    sentencePauseSeconds,
  );
  return all[chapter] ?? fault(`no text of chapter ${String(chapter)}`);
}
