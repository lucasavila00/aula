// The series hook of the rules of a check: one call with the videos of the checked folder (the
// rules of aula-method warn there when two videos get the same music bed).

import { type ResolvedVideo, type Rule, seriesFindings, type VideoFacts } from "@beff/aula-core";
import { pick } from "@beff/aula-core/pick";
import { definedAt, type Host } from "@beff/aula-core/run";
import type { Diagnostic } from "@beff/aula-core/text";
import { bedName, pickBed } from "@beff/aula-narration";

/** The facts of `video` for the series hook: its id, the line of its `AulaVideo` call, and its
 * music (the seed, and the bed that the seed picks). Load the engine first. */
function factsOf(video: ResolvedVideo, host: Host): VideoFacts {
  const frame = definedAt(video, host);
  return {
    id: video.id,
    place: pick(frame, ["file", "line", "col"]),
    music: video.music === false ? undefined : { seed: video.music.seed, bed: bedName(pickBed(video.music.seed)) },
  };
}

/** The findings of the `series` hooks of the rules of `videos` (the videos of one check): each
 * rule of the theme of any of them, one time (the first video with a rule of that id gives it),
 * with all the videos. */
export function seriesChecks(videos: readonly ResolvedVideo[], host: Host): Diagnostic[] {
  const rules = new Map<string, Rule>();
  for (const video of videos) {
    for (const rule of video.theme.ruleSet) if (!rules.has(rule.id)) rules.set(rule.id, rule);
  }
  if (rules.size === 0) return [];
  return seriesFindings(
    [...rules.values()],
    videos.map((video) => factsOf(video, host)),
  );
}
