// The saved files of a repository (`aula-mix/`, docs/contracts/build-play.md): all that a player needs to play it with no
// engine and no code of a chapter. For each chapter and each voice, it is the scene, its pictures and the texts of the
// slides. For each video, it is the thumbnail and the times by each voice. `saveSite` writes them (ADR 63). The sound of a
// chapter has one of two sources (`SiteVoices`):
//
// - `soundFiles`: the final sound, in a file. `aula mix` makes it from the speech that a host stores, and
//   `aula build --prebuilt` from the speech of its narrator. It draws each chapter on the speech of the voice, and mixes as
//   `aula export` does (`chapterMixer`).
// - `browserSpeech`: no sound. A plain `aula build` speaks each sentence one time and measures it, draws each
//   chapter on this clock, and saves what the voice of the browser speaks, and where.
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
  type SceneFile,
  type ScriptCue,
  videoMarkdown,
} from "aula-engine";
import type { LogCapability } from "aula-engine/capability";
import {
  type ChapterSound,
  type ChapterTimes,
  MIX_FILE,
  type SavedFile,
  type SavedScene,
  type SiteMix,
  type SpokenCue,
  type Starts,
  type VideoMusic,
  type VideoTimes,
} from "aula-engine/contract";
import { chapterMixer, type LoadedBed, loadMusicBed, musicStems, pickBed } from "aula-music";
import { type BundleCapability, type LocalVideo, paragraphsOf, slideTextFrame } from "aula-project";
import type { SiteCapability } from "aula-project/program";
import { cueSentences, narratedChapter, type Narrator, timeChapter } from "aula-voice";
import type { FsCapability } from "aula-voice/program";

import type { RepositoryModulesCapability, TypeCheckCapability } from "./capabilities.ts";
import { resolveRepositoryProjects } from "./repository-load.ts";

/** What makes the sound of a video uses. */
type SoundCapabilities = Capabilities<AssetsCapability | RunStorageCapability>;

/** What `saveSite` uses: it asks no voice. */
type SaveCapabilities = Capabilities<AssetsCapability | FsCapability | LogCapability | RunStorageCapability>;

/** Gives the speech of a sentence by a voice. */
export type SpeechOf = (voice: string, language: NarrationLanguage) => Narrator["speak"];

/** Gives the scene of the thumbnail of a video. */
export type ThumbnailOf = (project: LocalVideo) => Promise<SceneFile>;

/** What `saveSite` wrote: the name of each file, and the record of each video. */
export interface SavedFiles {
  files: string[];
  mix: SiteMix;
}

/** Writes a file with its name in the folder. */
type Write = (file: { name: string; bytes: Uint8Array }) => Promise<SavedFile>;

/** A chapter by one voice: its picture on the clock of the voice, and its sound. */
interface VoicedChapter {
  scene: SceneFile;
  timeline: DrawnTimeline;
  /** The number of the sentences of each cue. */
  sentences: number[];
  sound: ChapterSound;
}

/** The voices of a video. */
interface VideoVoices {
  /** The id of each one. */
  ids: readonly string[];
  /** The id of the initial one. */
  narrator: string;
  /** The music that the player plays under the speech: none when it is in the files of the sound. */
  music: VideoMusic | null | undefined;
  /** Chapter `index` by `voice`, with the cues `cues`. */
  chapter(voice: string, index: number, cues: readonly ScriptCue[], write: Write): Promise<VoicedChapter>;
}

/** Gives the voices of a video. */
export type SiteVoices = (project: LocalVideo) => Promise<VideoVoices>;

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

/** The prebuilt voices of each video, whose final sounds are files: `speech` gives their speech. */
export const soundFiles =
  (capabilities: SoundCapabilities, speech: SpeechOf): SiteVoices =>
  async (project) => {
    const { music, tts } = await getEngineMemoized(capabilities);
    const bed = await musicBed(capabilities, project.music);
    return {
      ids: project.prebuiltVoices,
      narrator: project.narrator,
      music: null,
      chapter: async (voice, index, cues, write) => {
        const speak = speech(voice, project.language);
        const spoken = await Promise.all(
          cues.map((cue) => Promise.all(cueSentences(capabilities, cue).map((sentence) => speak(sentence)))),
        );
        const { speeches, narration } = narratedChapter(
          capabilities,
          cues,
          spoken.map((sentences, i) => tts.joinSpeech(sentences, cues[i]?.sentencePause ?? fault("no cue"))),
        );
        const drawn = project.render(index, narration);
        if (drawn._tag === "Left") throw new Problems(drawn.left);
        const { scene, timeline } = drawn.right;
        const samples = speeches.map((one) => one.samples);
        using mixer = chapterMixer(capabilities, bed, timeline, samples, index, project.chapters);
        const sound = mixer.mix(samples);
        const { name } = await write(music.soundFile(sound));
        return {
          scene,
          timeline,
          sentences: spoken.map((sentences) => sentences.length),
          sound: { kind: "saved", file: name, tail: sound.length - timeline.samples },
        };
      },
    };
  };

/** The voice of the browser: `measure` gives the measured speech of a sentence. */
export const browserSpeech =
  (capabilities: SoundCapabilities, measure: (language: NarrationLanguage) => Narrator["measure"]): SiteVoices =>
  async (project) => {
    const { site, tts } = await getEngineMemoized(capabilities);
    const { language, music } = project;
    const voice = site.defaultVoice(language);
    return {
      ids: [voice],
      narrator: voice,
      music:
        music === false ? null : { track: music.track, stems: pickBed(capabilities, music.track, music.seed).files },
      chapter: async (_voice, index, cues) => {
        const measured = await Promise.all(
          cues.map(async (cue) => {
            const sentences = await Promise.all(cueSentences(capabilities, cue).map(measure(language)));
            return { sentences, clock: tts.joinMeasured(sentences, cue.sentencePause) };
          }),
        );
        const clocks = measured.map(({ clock }) => clock);
        const drawn = project.render(index, timeChapter(capabilities, cues, clocks));
        if (drawn._tag === "Left") throw new Problems(drawn.left);
        const { scene, timeline } = drawn.right;
        const spoken = measured.map(({ sentences, clock: { gap } }, at): SpokenCue => {
          const { pieces } = timeline.cues[at] ?? fault("no cue in the timeline of the chapter");
          return {
            pieces: pieces.map(({ from, at: place, samples }) => ({ from, at: place, samples })),
            gap,
            sentences: sentences.map(({ speech: { samples, sound, tokens, frames } }) => ({
              samples,
              sound,
              tokens: [...tokens],
              frames: [...frames],
            })),
          };
        });
        const sentences = spoken.map((cue) => cue.sentences.length);
        return { scene, timeline, sentences, sound: { kind: "spoken", cues: spoken } };
      },
    };
  };

/** The part of the times of a chapter that its drawing gives. The timeline of the video gives the rest. */
type SavedChapter = Omit<ChapterTimes, "cues" | "clips" | "captions"> & Pick<VoicedChapter, "sentences" | "timeline">;

/** Writes into `folder` the files of the videos `projects` (`MIX_FOLDER` of the contract), by the voices of `voicesOf`. The
 * name of a file is the SHA-256 of its bytes. */
export async function saveSite(
  capabilities: SaveCapabilities,
  projects: readonly LocalVideo[],
  voicesOf: SiteVoices,
  thumbnailOf: ThumbnailOf,
  folder: string,
): Promise<SavedFiles> {
  const { engine, catalog, music } = await getEngineMemoized(capabilities);
  const files = new Set<string>();
  const voices = await Promise.all(projects.map(async (project) => ({ project, own: await voicesOf(project) })));
  const count = voices.reduce((sum, { project, own }) => sum + project.chapters * own.ids.length, 0);
  let done = 0;
  capabilities.log.progress?.("saving the chapters");
  await capabilities.fs.mkdir(folder, { recursive: true });
  const videos: SiteMix["videos"] = {};
  for (const { project, own } of voices) {
    const names = new Set<string>();
    const write: Write = async ({ name, bytes }) => {
      if (!files.has(name)) await capabilities.fs.writeFile(path.join(folder, name), bytes);
      files.add(name);
      names.add(name);
      return { name, bytes: bytes.length };
    };
    const writeScene = async ({ bytes, pictures }: SceneFile): Promise<SavedScene> => {
      const scene = await write(music.savedScene(bytes));
      const saved: SavedFile[] = [];
      for (const picture of pictures) saved.push(await write(picture));
      return { scene, pictures: saved };
    };
    const read = project.script();
    if (read._tag === "Left") throw new Problems(read.left);
    const { script } = read.right;
    const texts = paragraphsOf(script);
    const slideTexts: (SavedScene | null | undefined)[] = [];
    for (const paragraphs of texts)
      slideTexts.push(paragraphs.length > 0 ? await writeScene(project.slideTexts(paragraphs)) : null);
    const markdown = videoMarkdown(
      capabilities,
      project.title,
      project.titles.map((title, index): [string, string[]] => [title, texts[index] ?? []]).slice(1),
      project.notice,
    );
    const times: Record<string, string> = {};
    const starts: Record<string, Starts> = {};
    for (const voice of own.ids) {
      const chapters: SavedChapter[] = [];
      for (const [index, cues] of script.entries()) {
        const { scene, timeline, sentences, sound } = await own.chapter(voice, index, cues, write);
        chapters.push({
          title: project.titles[index] ?? fault("no title"),
          samples: timeline.samples,
          sound,
          scene: await writeScene(scene),
          width: timeline.width,
          height: timeline.height,
          background: project.background,
          cardFrame: timeline.cardFrame,
          paragraphs: timeline.paragraphs.map(({ still, window, alt, hasEmbed }, at) => ({
            text: texts[index]?.[at] ?? fault("no text of a paragraph"),
            still,
            window,
            alt,
            embed: hasEmbed,
            textFrame: slideTextFrame(at),
          })),
          slideTexts: slideTexts[index],
          timeline,
          sentences,
        });
        done += 1;
        capabilities.log.progress?.(`saved ${String(done)}/${String(count)} chapters`);
      }
      const video = engine.videoTimeline(
        chapters.map(({ timeline }) => ({ tag: "drawn", val: timeline })),
        catalog.fps,
        project.language,
      );
      const made: VideoTimes = {
        language: project.language,
        notice: project.notice,
        captions: project.captions,
        markdown,
        outlines: [...video.outlines],
        music: own.music,
        chapters: chapters.map(({ timeline: _timeline, sentences, ...chapter }, index) => {
          const { cues, clips, captions } = video.chapters[index] ?? fault("no chapter in the timeline of the video");
          return {
            ...chapter,
            cues: cues.map(({ start, end }, at) => ({
              start: start.sample,
              end: end.sample,
              sentences: sentences[at] ?? fault("no sentences of a cue"),
            })),
            clips: clips.map(({ start, end, ...clip }) => ({ ...clip, start: start.sample, end: end.sample })),
            captions: captions.map(({ start, end, lines, words, shape }) => ({
              start: start.sample,
              end: end.sample,
              lines,
              words: words.map((word) => ({ text: word.text, start: word.start?.sample })),
              shape: [...shape],
            })),
          };
        }),
      };
      times[voice] = (await write(music.timesFile(JSON.stringify(made)))).name;
      // The first chapter is the title card, and the first cue of a chapter is its heading.
      const parts = video.chapters.slice(1);
      starts[voice] = {
        chapters: parts.map(({ start }) => start.seconds),
        paragraphs: parts.map(({ cues }) => cues.slice(1).map(({ start }) => start.seconds)),
        end: video.end.seconds,
      };
    }
    const thumbnail = await writeScene(await thumbnailOf(project));
    const player = { narrator: own.narrator, voices: [...own.ids], thumbnail, times };
    videos[project.id] = { files: [...names], starts, player };
  }
  return { files: [...files], mix: { videos } };
}

/** Draws the thumbnail of `project`. */
const drawThumbnail: ThumbnailOf = async (project) => {
  const module = await project.thumbnailModule();
  if (module._tag === "Left") throw new Problems(module.left);
  const drawn = project.thumbnail(module.right);
  if (drawn._tag === "Left") throw new Problems(drawn.left);
  return drawn.right;
};

/** `aula mix <speech> <out>`: the files of `saveSite` for the repository `folder`, and `mix.json`, the
 * record for the host. `speech` has the speech of each sentence, as `aula narrate` writes it: a file that is not there
 * is an error. */
export async function mix(
  capabilities: Capabilities<
    | AssetsCapability
    | BundleCapability
    | FsCapability
    | LogCapability
    | RepositoryModulesCapability
    | RunStorageCapability
    | SiteCapability
    | TypeCheckCapability
  >,
  folder: string,
  speech: string,
  out: string,
): Promise<void> {
  const { tts } = await getEngineMemoized(capabilities);
  capabilities.log.progress?.("loading the repository");
  const resolved = await resolveRepositoryProjects(capabilities, "mix", folder);
  if (resolved._tag === "Left") throw new Problems(resolved.left);
  const stored: SpeechOf = (voice, language) => async (sentence) => {
    const file = path.join(speech, tts.speechHash(voice, language, sentence));
    if (!capabilities.fs.existsSync(file))
      return fault(`${speech} has no speech of "${sentence.plain}" by ${voice}`, "make it with aula narrate");
    return tts.readSpeech(await capabilities.fs.readFile(file));
  };
  const made = await saveSite(
    capabilities,
    resolved.right.projects,
    soundFiles(capabilities, stored),
    drawThumbnail,
    out,
  );
  await capabilities.fs.writeFile(path.join(out, MIX_FILE), `${JSON.stringify(made.mix)}\n`);
  capabilities.log.out(`aula mix: ${String(made.files.length)} files`);
}
