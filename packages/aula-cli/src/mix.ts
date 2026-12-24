// The mix step of docs/contracts/build-play.md: the final sound of each chapter of a repository by each prebuilt voice, and
// the times of each video by each of these voices. `aula mix` makes them for a host from the speech that the host stores,
// and `aula build --prebuilt` makes them for its own site with the speech of its narrator: one function, `mixSite`
// (ADR 63).
//
// It draws each chapter against its narration, because a wait of the picture moves the speech after it. The mixer is
// that of `aula export` and of the player (`chapterMixer`), at the rate of the narration and at speed 1.
//
// It has the samples of one chapter in memory at a time, and writes each file before it makes the next one.

import path from "node:path";

import type { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  type DrawnTimeline,
  fault,
  getCatalogMemoized,
  getEngineMemoized,
  type NarrationLanguage,
  Problems,
  type RunStorageCapability,
} from "aula-engine";
import type { LogCapability } from "aula-engine/capability";
import { type ChapterTimeline, type ChapterTimes, MIX_FILE, type SiteMix, type VideoTimes } from "aula-engine/contract";
import { chapterMixer, type LoadedBed, loadMusicBed, musicStems, pickBed } from "aula-music";
import type { EsbuildCapability, LocalVideo } from "aula-project";
import type { SiteCapability } from "aula-project/program";
import { cueSentences, narratedChapter, type Narrator } from "aula-voice";
import type { FsCapability } from "aula-voice/program";

import type { RepositoryModulesCapability } from "./capabilities.ts";
import { resolveRepositoryProjects } from "./repository-load.ts";

/** What the mix step uses: it asks no voice. */
type MixCapabilities = Capabilities<AssetsCapability | FsCapability | LogCapability | RunStorageCapability>;

/** Gives the speech of a sentence by a voice. */
export type SpeechOf = (voice: string, language: NarrationLanguage) => Narrator["speak"];

/** What `mixSite` wrote: the name of each file, and the names of the times. */
export interface MixedFiles {
  files: string[];
  mix: SiteMix;
}

/** The bed of the music of a video, in the engine, or null for a video with no music. */
export async function musicBed(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  music: LocalVideo["music"],
): Promise<LoadedBed | null | undefined> {
  if (music === false) return null;
  const { files } = pickBed(capabilities, music.track, music.seed);
  const catalog = await getCatalogMemoized(capabilities);
  return loadMusicBed(capabilities, music.track, await musicStems(capabilities, files), catalog.mix);
}

/** The part of the timeline of a drawn chapter that the player and a host read. */
const savedTimeline = ({ samples, frames, narration, cues, clips }: DrawnTimeline): ChapterTimeline => ({
  samples,
  frames,
  narration: { endFrame: narration.endFrame, cues: narration.cues },
  cues,
  clips,
});

/** Writes into `folder` the final sound of each chapter of `projects` by each of its prebuilt voices, and the times of
 * each video by each of these voices. The name of a file is the SHA-256 of its bytes. */
export async function mixSite(
  capabilities: MixCapabilities,
  projects: readonly LocalVideo[],
  speech: SpeechOf,
  folder: string,
): Promise<MixedFiles> {
  const { music, tts } = await getEngineMemoized(capabilities);
  const files = new Set<string>();
  const write = async ({ name, bytes }: { name: string; bytes: Uint8Array }): Promise<string> => {
    if (!files.has(name)) await capabilities.fs.writeFile(path.join(folder, name), bytes);
    files.add(name);
    return name;
  };
  const count = projects.reduce((sum, { chapters, prebuiltVoices }) => sum + chapters * prebuiltVoices.length, 0);
  let done = 0;
  await capabilities.fs.mkdir(folder, { recursive: true });
  const videos: SiteMix["videos"] = {};
  for (const project of projects) {
    const script = project.script();
    if (script._tag === "Left") throw new Problems(script.left);
    const bed = await musicBed(capabilities, project.music);
    const times: Record<string, string> = {};
    for (const voice of project.prebuiltVoices) {
      const speak = speech(voice, project.language);
      const chapters: ChapterTimes[] = [];
      for (const [index, cues] of script.right.script.entries()) {
        const spoken = await Promise.all(
          cues.map((cue) => Promise.all(cueSentences(capabilities, cue).map((sentence) => speak(sentence)))),
        );
        const { speeches, narration } = narratedChapter(
          capabilities,
          cues,
          spoken.map((sentences, i) => tts.joinSpeech(sentences, cues[i]?.sentencePause ?? fault("no cue"))),
        );
        await project.readChapter?.(index);
        const drawn = project.render(index, narration, voice);
        if (drawn._tag === "Left") throw new Problems(drawn.left);
        const { timeline } = drawn.right;
        const samples = speeches.map((one) => one.samples);
        using mixer = chapterMixer(capabilities, bed, timeline, samples, index, project.chapters, timeline.sampleRate);
        const sound = mixer.mix(samples, 1);
        chapters.push({
          sound: await write(music.soundFile(sound)),
          tail: sound.length - timeline.samples,
          sentences: spoken.flat().map((one) => ({ samples: one.samples.length, words: [...one.words] })),
          timeline: savedTimeline(timeline),
        });
        done += 1;
        capabilities.log.progress?.(`mixed ${String(done)}/${String(count)} chapters`);
      }
      const made: VideoTimes = { chapters };
      times[voice] = await write(music.timesFile(JSON.stringify(made)));
    }
    videos[project.id] = times;
  }
  return { files: [...files], mix: { videos } };
}

/** `aula mix <speech> <out>`: the files of `mixSite` for the repository `folder`, and `mix.json` with the names of the
 * times. `speech` has the speech of each sentence, as `aula narrate` writes it: a file that is not there is an
 * error. */
export async function mix(
  capabilities: Capabilities<
    | AssetsCapability
    | EsbuildCapability
    | FsCapability
    | LogCapability
    | RepositoryModulesCapability
    | RunStorageCapability
    | SiteCapability
  >,
  folder: string,
  speech: string,
  out: string,
): Promise<void> {
  const { tts } = await getEngineMemoized(capabilities);
  const resolved = await resolveRepositoryProjects(capabilities, folder);
  if (resolved._tag === "Left") throw new Problems(resolved.left);
  const stored: SpeechOf = (voice, language) => async (sentence) => {
    const file = path.join(speech, tts.speechHash(voice, language, sentence));
    if (!capabilities.fs.existsSync(file))
      return fault(`${speech} has no speech of "${sentence.plain}" by ${voice}`, "make it with aula narrate");
    return tts.readSpeech(await capabilities.fs.readFile(file));
  };
  const made = await mixSite(capabilities, resolved.right.projects, stored, out);
  await capabilities.fs.writeFile(path.join(out, MIX_FILE), `${JSON.stringify(made.mix)}\n`);
  capabilities.log.out(`aula mix: ${String(made.files.length)} files`);
}
