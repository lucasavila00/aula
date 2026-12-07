// The music beds of the projects of one check: a warning when two projects get the same bed.

import type { ProjectDefinition } from "@beff/aula-core";
import { definedAt, type Host } from "@beff/aula-core/run";
import type { Diagnostic } from "@beff/aula-core/text";
import { bedName, pickBed } from "@beff/aula-narration";

/** A warning for each group of two or more projects of `projects` with the same music bed (the
 * same take of each instrument), and for each group with the same seed. A project with
 * `music: false` has no bed. Each warning is at the `defineProject` call of each project of the
 * group, and says to change the seed of one. Load the engine first. */
export function musicCollisions(
  projects: readonly { label: string; project: ProjectDefinition }[],
  host: Host,
): Diagnostic[] {
  const beds = new Map<string, { label: string; seed: string; project: ProjectDefinition }[]>();
  const seeds = new Map<string, { label: string; project: ProjectDefinition }[]>();
  for (const { label, project } of projects) {
    if (project.music === false) continue;
    const { seed } = project.music;
    const bed = bedName(pickBed(seed));
    beds.set(bed, [...(beds.get(bed) ?? []), { label, seed, project }]);
    seeds.set(seed, [...(seeds.get(seed) ?? []), { label, project }]);
  }
  const out: Diagnostic[] = [];
  const at = (project: ProjectDefinition): { file: string; line: number; col: number } => {
    const frame = definedAt(project, host);
    return { file: frame.file, line: frame.line, col: frame.col };
  };
  const warn = (code: string, message: string, group: readonly { project: ProjectDefinition }[]): void => {
    const [first, ...rest] = group;
    if (!first) return;
    out.push({
      severity: "warning",
      code,
      message,
      location: at(first.project),
      hint: 'change the seed of one project (for example, add "-2" to it): the seed only picks the bed',
      stack: [],
      related: rest.map(({ project }) => ({ label: "and here", location: at(project) })),
    });
  };
  for (const [seed, group] of seeds) {
    if (group.length < 2) continue;
    const names = group.map((g) => g.label).join(", ");
    warn("music-same-seed", `the projects ${names} have the same music seed ${JSON.stringify(seed)}`, group);
  }
  for (const [bed, group] of beds) {
    if (group.length < 2 || new Set(group.map((g) => g.seed)).size < 2) continue;
    const names = group.map((g) => `${g.label} (seed ${JSON.stringify(g.seed)})`).join(", ");
    warn("music-same-bed", `the projects ${names} get the same music bed: ${bed}`, group);
  }
  return out;
}
