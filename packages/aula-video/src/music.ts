// The music beds of the videos of one check: a warning when two videos get the same bed.

import type { AulaVideo } from "@beff/aula-core";
import { definedAt, type Host } from "@beff/aula-core/run";
import type { Diagnostic } from "@beff/aula-core/text";
import { bedName, pickBed } from "@beff/aula-narration";

/** A warning for each group of two or more videos of `videos` with the same music bed (the
 * same take of each instrument), and for each group with the same seed. A video with
 * `music: false` has no bed. Each warning is at the `AulaVideo` call of each video of the
 * group, and says to change the seed of one. Load the engine first. */
export function musicCollisions(videos: readonly { label: string; video: AulaVideo }[], host: Host): Diagnostic[] {
  const beds = new Map<string, { label: string; seed: string; video: AulaVideo }[]>();
  const seeds = new Map<string, { label: string; video: AulaVideo }[]>();
  for (const { label, video } of videos) {
    if (video.music === false) continue;
    const { seed } = video.music;
    const bed = bedName(pickBed(seed));
    beds.set(bed, [...(beds.get(bed) ?? []), { label, seed, video }]);
    seeds.set(seed, [...(seeds.get(seed) ?? []), { label, video }]);
  }
  const out: Diagnostic[] = [];
  const at = (video: AulaVideo): { file: string; line: number; col: number } => {
    const frame = definedAt(video, host);
    return { file: frame.file, line: frame.line, col: frame.col };
  };
  const warn = (code: string, message: string, group: readonly { video: AulaVideo }[]): void => {
    const [first, ...rest] = group;
    if (!first) return;
    out.push({
      severity: "warning",
      code,
      message,
      location: at(first.video),
      hint: 'change the seed of one video (for example, add "-2" to it): the seed only picks the bed',
      stack: [],
      related: rest.map(({ video }) => ({ label: "and here", location: at(video) })),
    });
  };
  for (const [seed, group] of seeds) {
    if (group.length < 2) continue;
    const names = group.map((g) => g.label).join(", ");
    warn("music-same-seed", `the videos ${names} have the same music seed ${JSON.stringify(seed)}`, group);
  }
  for (const [bed, group] of beds) {
    if (group.length < 2 || new Set(group.map((g) => g.seed)).size < 2) continue;
    const names = group.map((g) => `${g.label} (seed ${JSON.stringify(g.seed)})`).join(", ");
    warn("music-same-bed", `the videos ${names} get the same music bed: ${bed}`, group);
  }
  return out;
}
