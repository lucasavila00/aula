// The mix step of docs/contracts/build-play.md: all that a player needs to play a repository with no engine. For each
// chapter and each prebuilt voice, it is the scene, its pictures, the texts of the slides and the final sound. For each
// video, it is the thumbnail and the times by each of these voices. `aula mix` makes them for a host from the speech that
// the host stores, and `aula build --prebuilt` makes them for its own site with the speech of its narrator: one function,
// `mixSite` (ADR 63).
//
// It draws each chapter against its narration, so the scene has the clock of the voice. The mixer is
// that of `aula export` and of the player (`chapterMixer`), at the rate of the narration and at speed 1.
//
// It has the scene and the samples of one chapter in memory at a time, and writes each file before it makes the next one.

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
  videoMarkdown,
} from "aula-engine";
import type { LogCapability } from "aula-engine/capability";
import {
  type ChapterTimes,
  MIX_FILE,
  type SavedFile,
  type SavedScene,
  type SiteMix,
  type Starts,
  type VideoTimes,
} from "aula-engine/contract";
import { chapterMixer, type LoadedBed, loadMusicBed, musicStems, pickBed } from "aula-music";
import { type EsbuildCapability, type LocalVideo, paragraphsOf, slideTextFrame } from "aula-project";
import type { SiteCapability } from "aula-project/program";
import { cueSentences, narratedChapter, type Narrator } from "aula-voice";
import type { FsCapability } from "aula-voice/program";

import type { RepositoryModulesCapability, TypeCheckCapability } from "./capabilities.ts";
import { resolveRepositoryProjects } from "./repository-load.ts";

/** What the mix step uses: it asks no voice. */
type MixCapabilities = Capabilities<AssetsCapability | FsCapability | LogCapability | RunStorageCapability>;

/** Gives the speech of a sentence by a voice. */
export type SpeechOf = (voice: string, language: NarrationLanguage) => Narrator["speak"];

/** Gives the scene of the thumbnail of a video. */
export type ThumbnailOf = (project: LocalVideo) => Promise<SceneFile>;

/** What `mixSite` wrote: the name of each file, and the record of each video. */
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

/** The part of the times of a chapter that its drawing and its mix give. The timeline of the video gives the rest. */
type DrawnChapter = Omit<ChapterTimes, "cues" | "clips" | "captions"> & {
  timeline: DrawnTimeline;
  /** The number of the sentences of each cue. */
  sentences: number[];
};

/** Writes into `folder` the files of the videos `projects` (`MIX_FOLDER` of the contract). The name of a file is the
 * SHA-256 of its bytes. */
export async function mixSite(
  capabilities: MixCapabilities,
  projects: readonly LocalVideo[],
  speech: SpeechOf,
  thumbnailOf: ThumbnailOf,
  folder: string,
): Promise<MixedFiles> {
  const { engine, catalog, music, site, tts } = await getEngineMemoized(capabilities);
  const files = new Set<string>();
  const count = projects.reduce((sum, { chapters, prebuiltVoices }) => sum + chapters * prebuiltVoices.length, 0);
  let done = 0;
  capabilities.log.progress?.("mixing the chapters");
  await capabilities.fs.mkdir(folder, { recursive: true });
  const videos: SiteMix["videos"] = {};
  for (const project of projects) {
    const names = new Set<string>();
    const write = async ({ name, bytes }: { name: string; bytes: Uint8Array }): Promise<SavedFile> => {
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
    for (const own of texts) slideTexts.push(own.length > 0 ? await writeScene(project.slideTexts(own)) : null);
    const markdown = videoMarkdown(
      capabilities,
      project.title,
      project.titles.map((title, index): [string, string[]] => [title, texts[index] ?? []]).slice(1),
      project.notice,
    );
    const bed = await musicBed(capabilities, project.music);
    const times: Record<string, string> = {};
    const starts: Record<string, Starts> = {};
    for (const voice of project.prebuiltVoices) {
      const speak = speech(voice, project.language);
      const chapters: DrawnChapter[] = [];
      for (const [index, cues] of script.entries()) {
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
        const { scene, timeline, background } = drawn.right;
        const samples = speeches.map((one) => one.samples);
        using mixer = chapterMixer(capabilities, bed, timeline, samples, index, project.chapters, timeline.sampleRate);
        const sound = mixer.mix(samples, 1);
        chapters.push({
          title: project.titles[index] ?? fault("no title"),
          samples: timeline.samples,
          tail: sound.length - timeline.samples,
          sound: (await write(music.soundFile(sound))).name,
          scene: await writeScene(scene),
          width: timeline.width,
          height: timeline.height,
          background,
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
          sentences: spoken.map((sentences) => sentences.length),
        });
        done += 1;
        capabilities.log.progress?.(`mixed ${String(done)}/${String(count)} chapters`);
      }
      const video = engine.videoTimeline(
        chapters.map(({ timeline }) => ({ tag: "drawn", val: timeline })),
        catalog.fps,
        project.language,
      );
      const made: VideoTimes = {
        language: project.language,
        notice: site.runNotice(voice, project.notice),
        captions: project.captions,
        markdown,
        outlines: [...video.outlines],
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
    const saved = { thumbnail: await writeScene(await thumbnailOf(project)), times };
    const { narrator } = project;
    videos[project.id] = {
      files: [...names],
      starts,
      player: { narrator, prebuiltVoices: [...project.prebuiltVoices], mix: saved },
    };
  }
  return { files: [...files], mix: { videos } };
}

/** Draws the thumbnail of `project`. */
const drawThumbnail: ThumbnailOf = async (project) => {
  const module = await project.thumbnailModule();
  if (module._tag === "Left") throw new Problems(module.left);
  const drawn = project.thumbnail(module.right);
  if (drawn._tag === "Left") throw new Problems(drawn.left);
  return drawn.right.scene;
};

/** `aula mix <speech> <out>`: the files of `mixSite` for the repository `folder`, and `mix.json`, the
 * record for the host. `speech` has the speech of each sentence, as `aula narrate` writes it: a file that is not there
 * is an error. */
export async function mix(
  capabilities: Capabilities<
    | AssetsCapability
    | EsbuildCapability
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
  const made = await mixSite(capabilities, resolved.right.projects, stored, drawThumbnail, out);
  await capabilities.fs.writeFile(path.join(out, MIX_FILE), `${JSON.stringify(made.mix)}\n`);
  capabilities.log.out(`aula mix: ${String(made.files.length)} files`);
}
