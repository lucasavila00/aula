// The series hook of the rules of a check: one call with the videos of the checked folder (the
// rules of aula-method warn there when two videos get the same music bed).

import { type LazyVideo, type Rule, seriesFindings, type VideoFacts } from "@beff/aula";
import { definedAt, type EngineClient, type Host, type Diagnostic } from "aula-engine";
import { bedName, pickBed } from "./music.ts";

/** What the series hook reads of a video: no chapter. */
type SeriesVideo = Pick<LazyVideo, "id" | "theme" | "music" | "call">;

/** The facts of `video` for the series hook: its id, the line of its `AulaVideo` call, and its
 * music (the seed, and the bed that the seed picks in the track of its theme: the name starts with
 * the track, so two videos get the same bed only in one track). */
function factsOf(engine: EngineClient, video: SeriesVideo, host: Host): VideoFacts {
  const frame = definedAt(video, host);
  return {
    id: video.id,
    place: { file: frame.file, line: frame.line, col: frame.col },
    music:
      video.music === false
        ? undefined
        : {
            seed: video.music.seed,
            bed: bedName(video.music.track, pickBed(engine, video.music.track, video.music.seed)),
          },
  };
}

/** The findings of the `series` hooks of the rules of `videos` (the videos of one check): each
 * rule of the theme of any of them, one time (the first video with a rule of that id gives it),
 * with all the videos. */
export function seriesChecks(engine: EngineClient, videos: readonly SeriesVideo[], host: Host): Diagnostic[] {
  const rules = new Map<string, Rule>();
  for (const video of videos) {
    for (const rule of video.theme.ruleSet) if (!rules.has(rule.id)) rules.set(rule.id, rule);
  }
  if (rules.size === 0) return [];
  return seriesFindings(
    [...rules.values()],
    videos.map((video) => factsOf(engine, video, host)),
  );
}
