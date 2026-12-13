// The hosted files that the projects of a site use (#958): the files of the voices that they can
// speak with, and the stems of their music beds. `aula site --copy-assets` copies them into the
// site (`SITE_ASSETS`).

import { DEFAULT_LANGUAGE, DEFAULT_VOICE, type Music, type NarrationLanguage, type Voice } from "@beff/aula-core";

import { assetPath, assetUrl } from "./assets.ts";
import { MUSIC_HOST, pickBed } from "./music.ts";
import { type PinnedFile, voiceFiles } from "./voices.ts";

/** The hosted files of `projects`, sorted by path, each one time: the files of aula-voice in the
 * language of each project (a page that cannot run a voice plays aula-voice of its language),
 * of the narrator of each project (its theme's), and the stems of the bed of each project with
 * music. Load the engine first (`pickBed`). */
export function projectFiles(
  projects: readonly {
    readonly music: Music;
    readonly narrator: Voice;
    readonly language?: NarrationLanguage;
  }[],
): PinnedFile[] {
  const files = new Map<string, PinnedFile>();
  for (const project of projects) {
    const language = project.language ?? DEFAULT_LANGUAGE;
    for (const file of voiceFiles(DEFAULT_VOICE, language)) files.set(file.path, file);
    for (const file of voiceFiles(project.narrator, language)) files.set(file.path, file);
  }
  for (const project of projects) {
    if (project.music === false) continue;
    for (const stem of pickBed(project.music.seed)) {
      files.set(assetPath(stem), { ...stem, path: assetPath(stem), url: assetUrl(MUSIC_HOST, stem) });
    }
  }
  return [...files.values()].toSorted((a, b) => (a.path < b.path ? -1 : 1));
}
