// The written text of a video, as the narrator takes it.
import { placeOf } from "./errors.ts";
import { type Lexicon, lexiconEntries } from "./lexicon.ts";
import type { Host } from "./run.ts";
import type { ChapterText } from "./generated/interfaces/aula-engine-types.js";
import type { FilePlace } from "./generated/check.ts";
import type { VideoText } from "./generated/narration.ts";

/** The fields of a video (`ResolvedVideo` of `@beff/aula`) that the narrator reads. */
export interface NarratedVideo {
  /** The place of the title in `aula.json`, from the folder of `aula.json`. */
  readonly place: FilePlace;
  readonly theme: {
    readonly narration: {
      readonly lexicon: Lexicon;
      readonly speakTitle: boolean;
      readonly speakHeadings: boolean;
      readonly paragraphPauseSeconds: number;
      readonly sentencePauseSeconds: number;
    };
  };
}

/** The written text of `video`, whose chapters have the texts `chapters`, the intro first: what the narrator makes the narration
 * script from. */
export function videoText(video: NarratedVideo, chapters: readonly ChapterText[], host: Host): VideoText {
  const { lexicon, speakTitle, speakHeadings, paragraphPauseSeconds, sentencePauseSeconds } = video.theme.narration;
  const place = placeOf(video.place, host);
  return {
    lexicon: { place, entries: lexiconEntries(lexicon) },
    speakTitle,
    speakHeadings,
    paragraphPauseSeconds,
    sentencePauseSeconds,
    chapters: [...chapters],
  };
}
