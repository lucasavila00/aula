// The series hook of the rules of a check: one call with the videos of the checked folder (the
// rules of aula-method warn there when two videos get the same music bed).

import { type LazyVideo, rulesOf, seriesFindings, type VideoFacts } from "@beff/aula";
import type { Capabilities } from "@beff/diy";
import { definedAt, type Host, type Diagnostic, type RunStorageCapability } from "aula-engine";
import { pickBed } from "./music.ts";

/** What the series hook reads of a video: no chapter. */
type SeriesVideo = Pick<LazyVideo, "id" | "theme" | "music" | "call" | "language">;

/** The facts of `video` for the series hook: its id, the line of its `AulaVideo` call, and its
 * music (the seed, and the bed that the seed picks in the track of its theme: the name starts with
 * the track, so two videos get the same bed only in one track). */
function factsOf(capabilities: Capabilities<RunStorageCapability>, video: SeriesVideo, host: Host): VideoFacts {
  const frame = definedAt(video, host);
  return {
    id: video.id,
    place: { file: frame.file, line: frame.line, col: frame.col },
    music:
      video.music === false
        ? undefined
        : {
            seed: video.music.seed,
            bed: pickBed(capabilities, video.music.track, video.music.seed).name,
          },
  };
}

/** The findings of the `series` hooks of the rules of `videos` (the videos of one check): each
 * rule of the theme of any of them, one time (the first video with a rule of that id gives it),
 * with all the videos. */
export function seriesChecks(
  capabilities: Capabilities<RunStorageCapability>,
  videos: readonly SeriesVideo[],
  host: Host,
): Diagnostic[] {
  const first = videos[0];
  if (first == null) return [];
  return seriesFindings(
    rulesOf(videos),
    videos.map((video) => factsOf(capabilities, video, host)),
    first.language,
  );
}
