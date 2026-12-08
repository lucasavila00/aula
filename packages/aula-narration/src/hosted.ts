// The hosted files that the projects of a site use (#958): the files of the voices that they can
// speak with, and the stems of their music beds. `aula site --copy-assets` copies them into the
// site (`SITE_ASSETS`).

import { DEFAULT_VOICE, type ProjectDefinition, type Voice } from "@beff/aula-core";

import { assetPath, assetUrl } from "./assets.ts";
import { MUSIC_HOST, pickBed } from "./music.ts";
import { type PinnedFile, VOICES } from "./voices.ts";

/** The hosted files of `projects`, sorted by path, each one time: the files of aula-voice (a page
 * that cannot run a voice plays aula-voice), of the `recommendedNarrator` of each project and of
 * `voice` (`aula site --voice`), and the stems of the bed of each project with music. Load the engine first (`pickBed`). */
export function projectFiles(
  projects: readonly Pick<ProjectDefinition, "music" | "recommendedNarrator">[],
  voice?: Voice,
): PinnedFile[] {
  const files = new Map<string, PinnedFile>();
  const voices = new Set([
    DEFAULT_VOICE,
    ...projects.map((project) => project.recommendedNarrator),
    ...(voice === undefined ? [] : [voice]),
  ]);
  for (const each of voices) for (const file of VOICES[each].files) files.set(file.path, file);
  for (const project of projects) {
    if (project.music === false) continue;
    for (const stem of pickBed(project.music.seed)) {
      files.set(assetPath(stem), { ...stem, path: assetPath(stem), url: assetUrl(MUSIC_HOST, stem) });
    }
  }
  return [...files.values()].toSorted((a, b) => (a.path < b.path ? -1 : 1));
}
