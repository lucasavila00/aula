// The hosted files that the projects of a site use (#958, #1560): the files of the voices that the
// site bundles, and the stems of the music beds of its projects. `aula site --copy-assets` copies
// them into the site (`SITE_ASSETS`).

import { DEFAULT_VOICE, type NarrationLanguage, type ResolvedMusic, type Voice, voices } from "@beff/aula";

import {
  assetPath,
  assetUrl,
  type EngineClient,
  hasTagger,
  type PinnedFile,
  TAGGER_FILES,
  wrongArgument,
} from "aula-engine";
import { voiceFiles } from "aula-voice";
import { MUSIC_HOST, pickBed } from "./music.ts";

/** The voices that a site bundles besides the aula voice (`bundle.voices` of `aula.json`):
 * `"all"`, or a list of ids. */
export type BundledVoices = "all" | readonly Voice[];

/** The voices that a site with the bundle `bundled` has, in the order of `voices`: the aula voice
 * and the voices of `bundled`. */
export const siteVoices = (bundled: BundledVoices): Voice[] =>
  voices.filter((voice) => voice === DEFAULT_VOICE || bundled === "all" || bundled.includes(voice));

/** The hosted files of `projects`, sorted by path, each one time: the files of aula-voice in the
 * language of each project, of each voice of `bundled`, the files of the tagger of the language
 * of each project that has one, and the stems of the bed of each project with music (the 4 stems of its track that its seed picks). A voice that a project recommends (its theme's narrator) or uses and that the site
 * does not bundle throws: nothing adds it. */
export function projectFiles(
  engine: EngineClient,
  projects: readonly {
    readonly id: string;
    readonly music: ResolvedMusic;
    readonly narrator: Voice;
    readonly voice: Voice;
    readonly language: NarrationLanguage;
  }[],
  bundled: BundledVoices,
): PinnedFile[] {
  const inSite = siteVoices(bundled);
  for (const project of projects) {
    for (const [verb, voice] of [
      ["recommends", project.narrator],
      ["uses", project.voice],
    ] as const) {
      if (inSite.includes(voice)) continue;
      throw wrongArgument(
        `video "${project.id}" ${verb} "${voice}", but --copy-assets bundles only the voices in bundle.voices of aula.json, and "${voice}" is not there`,
        `add "${voice}" to bundle.voices of aula.json`,
      );
    }
  }
  const files = new Map<string, PinnedFile>();
  for (const project of projects) {
    for (const voice of inSite) {
      for (const file of voiceFiles(voice, project.language)) files.set(file.path, file);
    }
  }
  // A project of a language with a tagger has the files of its tagger, with their license files.
  for (const project of projects) {
    if (!hasTagger(project.language)) continue;
    for (const file of Object.values(TAGGER_FILES[project.language])) files.set(file.path, file);
  }
  for (const project of projects) {
    if (project.music === false) continue;
    for (const stem of pickBed(engine, project.music.track, project.music.seed)) {
      files.set(assetPath(stem), { ...stem, path: assetPath(stem), url: assetUrl(MUSIC_HOST, stem) });
    }
  }
  return [...files.values()].toSorted((a, b) => (a.path < b.path ? -1 : 1));
}
