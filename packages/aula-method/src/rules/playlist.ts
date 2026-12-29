// The rules of the videos of a playlist: one call with every video of the checked folder.

import type { NoOptions, Rule, VideoFacts } from "@beff/aula";

const HINT = 'change the seed of one video (for example, add "-2" to it): the seed only picks the bed';

/** The videos of `videos` with music, grouped by `key`, in the order of the videos. */
function groups(
  videos: readonly VideoFacts[],
  key: (music: NonNullable<VideoFacts["music"]>) => string,
): Map<string, (VideoFacts & { music: NonNullable<VideoFacts["music"]> })[]> {
  const out = new Map<string, (VideoFacts & { music: NonNullable<VideoFacts["music"]> })[]>();
  for (const video of videos) {
    const music = video.music;
    if (music == null) continue;
    const k = key(music);
    out.set(k, [...(out.get(k) ?? []), { ...video, music }]);
  }
  return out;
}

/** The place of the first video of `group`, and "and here" at each other one. */
const places = (group: readonly VideoFacts[]) => ({
  at: group[0]?.place,
  related: group.slice(1).map((v) => ["and here", v.place] as const),
});

/** `music-same-seed`: two videos of the playlist with the same music seed. */
export const musicSameSeed: Rule<NoOptions> = {
  summary: "Two videos of the playlist have the same music seed.",
  options: {},
  create: () => ({
    playlist(videos, report) {
      for (const [seed, group] of groups(videos, (m) => m.seed)) {
        if (group.length < 2) continue;
        const names = group.map((v) => v.localId).join(", ");
        report({
          message: `the videos ${names} have the same music seed ${JSON.stringify(seed)}`,
          hint: HINT,
          ...places(group),
        });
      }
    },
  }),
};

/** `music-same-bed`: two videos of the playlist whose seeds pick the same music bed. */
export const musicSameBed: Rule<NoOptions> = {
  summary: "Two videos of the playlist with different seeds get the same music bed.",
  options: {},
  create: () => ({
    playlist(videos, report) {
      for (const [bed, group] of groups(videos, (m) => m.bed)) {
        if (group.length < 2 || new Set(group.map((v) => v.music.seed)).size < 2) continue;
        const names = group.map((v) => `${v.localId} (seed ${JSON.stringify(v.music.seed)})`).join(", ");
        report({ message: `the videos ${names} get the same music bed: ${bed}`, hint: HINT, ...places(group) });
      }
    },
  }),
};
