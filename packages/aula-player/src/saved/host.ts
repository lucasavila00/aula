// The saved videos of a prebuilt page, in its worker. They take the place of the build (build/host.ts) for the page, with
// the same messages: the page does not know if a video is drawn or saved.
//
// `aula mix` drew each chapter with each prebuilt voice, and mixed its sound (packages/aula-cli/src/mix.ts). The file of the
// times of a video by a voice has all that the player shows of it but the scenes, the pictures and the sounds. So the
// timeline, the captions, the text of the article and the length are there after one small file. The loader (loader.ts) loads the rest around
// the position. The article, the slides and the thumbnails read the scenes that they show.

import type { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  fault,
  getSamplerMemoized,
  type RunStorageCapability,
  type SamplerModule,
  type SceneFile,
  type Time,
} from "aula-engine";
import type { ClockCapability, HttpCapability } from "aula-engine/capability";
import type { ChapterTimes, PrebuiltSite, PrebuiltVideo, VideoTimes } from "aula-engine/contract";
import type { BuildState, BuiltChapter, Place, PlayedVideo } from "aula-project";
import { effectiveVoice, type VoiceChoice } from "aula-voice";

import type { FromBuild, ToBuild } from "../build/protocol.ts";
import { statePost } from "../build/state-post.ts";
import { transferables } from "../pool/transfer.ts";
import type { SlideChapterBytes } from "../render/protocol.ts";
import { getTimesMemoized, readScene } from "./files.ts";
import { type VideoLoader, videoLoader } from "./loader.ts";

/** The bag of the worker of a prebuilt page. */
export type SavedIo = AssetsCapability | ClockCapability | HttpCapability | RunStorageCapability;

/** The start of a video. */
const START: Time = { sample: 0, seconds: 0 };

/** The timeline of the video with the times `times`, as the engine gives it for a drawn video. The module of the sampler
 * makes each second (ADR 13). */
function playedVideo(module: SamplerModule, { outlines, chapters }: VideoTimes): PlayedVideo {
  const samples = chapters.flatMap(({ cues, clips, captions }) => [
    ...[...cues, ...clips, ...captions].flatMap(({ start, end }) => [start, end]),
    ...captions.flatMap(({ words }) => words.flatMap(({ start }) => (start == null ? [] : [start]))),
  ]);
  const timeline = module.timeline(
    chapters.map((chapter) => chapter.samples),
    new Set(samples),
  );
  const time = (sample: number): Time =>
    timeline.times.get(sample) ?? fault("the timeline has no such sample", "report it");
  const played = timeline.chapters.flatMap((span, index) => {
    const chapter = chapters[index];
    if (chapter == null) return [];
    const { cues, clips, captions } = chapter;
    return {
      ...span,
      cues: cues.map((cue) => ({ start: time(cue.start), end: time(cue.end) })),
      clips: clips.map((clip) => ({ ...clip, start: time(clip.start), end: time(clip.end) })),
      captions: captions.map(({ start, end, lines, words, shape }) => ({
        start: time(start),
        end: time(end),
        lines: [...lines],
        words: words.map((word) => ({ text: word.text, start: word.start == null ? undefined : time(word.start) })),
        shape: Int32Array.from(shape),
      })),
    };
  });
  const end = played.at(-1)?.end ?? START;
  return { sampleRate: timeline.sampleRate, end, chapters: played, outlines: Int32Array.from(outlines) };
}

/** The video that the page watches, by one voice. */
interface Open {
  voice: string;
  times: VideoTimes;
  video: PlayedVideo;
  loader: VideoLoader;
  /** What the page shows of each chapter whose scene is loaded. */
  shown: Map<number, BuiltChapter>;
}

/** The saved videos of `site`, with the player's setting of the voice `voices` at the start: `post` posts a message to
 * the page, and `sendSlides` sends the scenes of a slide straight to the render task. Give it each message of the page. */
export function savedHost(
  capabilities: Capabilities<SavedIo>,
  site: PrebuiltSite,
  post: (message: FromBuild, transfer: Transferable[]) => void,
  sendSlides: (message: SlideChapterBytes, transfer: Transferable[]) => void,
  voices: VoiceChoice,
): (message: ToBuild) => void {
  const states = statePost(post);
  let choice = voices;
  let rate: number | null | undefined = null;
  let speed = 1;
  let place: Place = { chapter: 0, seconds: 0 };
  /** The video that the page watches, with the number of the watch: null before the first one. */
  let watched: { watch: number; name: string } | null | undefined = null;
  let open: Open | null | undefined = null;
  /** The chapters of the voice before a change of it: the player shows each one until the new one is loaded. */
  let held: (BuiltChapter | undefined | null)[] = [];
  /** The number of the last `load`: an older one that ends is dropped. */
  let loads = 0;

  const videoOf = (name: string): PrebuiltVideo =>
    (Object.hasOwn(site.videos, name) ? site.videos[name] : null) ??
    fault(`the page has no saved video ${name}`, "build the site again");
  const voiceOf = (video: PrebuiltVideo): string => effectiveVoice(video.narrator, choice);
  /** The times of the video `name` by the voice of the setting. */
  const timesOf = (name: string): Promise<VideoTimes> => {
    const video = videoOf(name);
    const voice = voiceOf(video);
    const file = video.mix.times[voice] ?? fault(`no times of ${name} by ${voice}`, "build the site again");
    return getTimesMemoized(capabilities, site.mixFolder, file);
  };
  /** The chapter `chapter` of the video `name`: 0 is the title card. */
  const chapterOf = async (name: string, chapter: number): Promise<ChapterTimes> =>
    (await timesOf(name)).chapters[chapter] ?? fault(`${name} has no chapter ${String(chapter)}`, "report it");
  const read = (scene: ChapterTimes["scene"]): Promise<SceneFile> => readScene(capabilities, site.mixFolder, scene);

  /** Chapter `index` as the page shows it: loaded, held from the voice before, or not there. */
  const chapterNow = ({ loader, shown, times }: Open, index: number): BuiltChapter | null | undefined => {
    const scene = loader.scene(index);
    const chapter = times.chapters[index];
    if (scene == null || chapter == null) {
      shown.delete(index);
      return held[index];
    }
    const known = shown.get(index);
    if (known?.scene === scene) return known;
    const { width, height, background, cues } = chapter;
    const made: BuiltChapter = {
      scene,
      width,
      height,
      // Its sound is in the pieces.
      soundRate: 0,
      sound: undefined,
      cues: cues.map(({ sentences }) => ({ spoken: true, sentences })),
      background,
      stale: false,
    };
    shown.set(index, made);
    return made;
  };

  /** Posts the state of the open video. Before the times came, it has no chapter. During a change of the voice, the page
   * keeps the state that it has. */
  const changed = (): void => {
    if (watched == null || (open == null && held.length > 0)) return;
    const none = { stems: null, errors: [], warnings: [], place: { ...place }, speed };
    if (open == null) {
      const video = { sampleRate: 1, end: START, chapters: [], outlines: new Int32Array() };
      const empty = { timeline: [], duration: 0, soundStarts: [], paragraphs: [], chapters: [], speeches: [] };
      const state = { ...none, ...empty, building: true, video, voice: "", theme: null, markdown: "", pieces: [] };
      states.send(watched.watch, state, []);
      return;
    }
    const { loader, times, video, voice } = open;
    const { narrator, prebuiltVoices } = videoOf(watched.name);
    const state: BuildState = {
      ...none,
      building: loader.working(),
      video,
      timeline: times.chapters.map(({ title }, i) => ({ title, start: video.chapters[i]?.start.seconds ?? 0 })),
      duration: video.end.seconds,
      soundStarts: loader.starts(),
      voice,
      theme: {
        narrator,
        prebuiltVoices,
        language: times.language,
        captions: times.captions,
        pauses: null,
        notice: times.notice,
      },
      paragraphs: times.chapters.map(({ paragraphs }) => paragraphs.map(({ text }) => text)),
      markdown: times.markdown,
      chapters: times.chapters.map((_, index) => (open == null ? null : chapterNow(open, index))),
      pieces: loader.pieces(),
      speeches: times.chapters.map(() => null),
    };
    states.send(watched.watch, state, []);
  };

  /** The second of the video at the position of the player. */
  const position = (video: PlayedVideo): number => {
    const { start, end } = video.chapters[place.chapter] ?? { start: START, end: video.end };
    return Math.min(start.seconds + Math.max(place.seconds, 0), end.seconds);
  };

  /** Loads the watched video by the voice of the setting, in place of the open one. */
  const load = async (): Promise<void> => {
    if (watched == null) return;
    const { name } = watched;
    const voice = voiceOf(videoOf(name));
    if (open?.voice === voice) {
      open.loader.place(position(open.video));
      changed();
      return;
    }
    const number = ++loads;
    if (open != null) {
      const before = open;
      held = before.times.chapters.map((_, index) => {
        const chapter = chapterNow(before, index);
        return chapter && { ...chapter, stale: true, cues: chapter.cues.map((cue) => ({ ...cue, spoken: false })) };
      });
      before.loader[Symbol.dispose]();
    }
    open = null;
    const [times, module] = await Promise.all([timesOf(name), getSamplerMemoized(capabilities)]);
    if (number !== loads) return;
    const video = playedVideo(module, times);
    const { seconds } = video.end;
    const loader = videoLoader(capabilities, module, site.mixFolder, times.chapters, seconds, position(video), () => {
      if (number === loads) changed();
    });
    if (speed !== 1) loader.speed(speed);
    if (rate != null) loader.rate(rate);
    open = { voice, times, video, loader, shown: new Map() };
    post({ kind: "stage", stage: "project" }, []);
    changed();
  };

  /** The slides of a chapter: its scenes go to the render task under `key`, and the page gets what it shows. */
  const slides = async ({ id, name, chapter, key }: Extract<ToBuild, { kind: "slides" }>): Promise<void> => {
    const { scene, slideTexts, cardFrame, paragraphs } = await chapterOf(name, chapter);
    const [picture, texts] = await Promise.all([read(scene), slideTexts == null ? null : read(slideTexts)]);
    const bytes: SlideChapterBytes = { kind: "chapter", key, scene: picture, texts };
    sendSlides(bytes, transferables(bytes));
    const shown = {
      key,
      cardFrame,
      frames: paragraphs.map(({ still }) => still),
      windows: paragraphs.map(({ window }) => window),
      alts: paragraphs.map(({ alt }) => alt),
      embeds: paragraphs.map(({ embed }) => embed),
      textFrames: paragraphs.map(({ textFrame }) => textFrame),
    };
    post({ kind: "slided", id, slides: shown }, []);
  };

  /** The stills of a chapter for the article. A chapter with no paragraph has none. */
  const stills = async ({ id, name, chapter }: Extract<ToBuild, { kind: "stills" }>): Promise<void> => {
    const { scene, paragraphs } = await chapterOf(name, chapter + 1);
    if (paragraphs.length === 0) {
      post({ kind: "stilled", id, stills: null }, []);
      return;
    }
    const picture = await read(scene);
    const [frames, alts] = [paragraphs.map(({ still }) => still), paragraphs.map(({ alt }) => alt)];
    post({ kind: "stilled", id, stills: { scene: picture, frames, alts } }, transferables(picture));
  };

  const thumbnail = async (id: number, name: string): Promise<void> => {
    const scene = await read(videoOf(name).mix.thumbnail);
    post({ kind: "thumbnailed", id, scene, problem: null }, transferables(scene));
  };

  post({ kind: "stage", stage: "engine" }, []);
  return (message) => {
    switch (message.kind) {
      case "watch":
        states.start();
        if (watched?.name !== message.name) {
          open?.loader[Symbol.dispose]();
          open = null;
          held = [];
          place = { chapter: 0, seconds: 0 };
        }
        watched = { watch: message.watch, name: message.name };
        changed();
        void load();
        return;
      case "seek":
        if (watched?.name !== message.name) return;
        place = message.place;
        open?.loader.place(position(open.video));
        changed();
        return;
      case "voices":
        choice = message.voices;
        place = message.place;
        void load();
        return;
      case "rate":
        rate = message.rate;
        open?.loader.rate(rate);
        return;
      case "speed":
        if (speed === message.speed) return;
        speed = message.speed;
        open?.loader.speed(speed);
        changed();
        return;
      case "stills":
        void stills(message);
        return;
      case "slides":
        void slides(message);
        return;
      case "thumbnail":
        void thumbnail(message.id, message.name);
        return;
      // A saved video has no narrator to wait for, no code to read, and its pauses and its music are in its sound.
      case "playing":
      case "files":
      case "tune":
        return;
    }
  };
}
