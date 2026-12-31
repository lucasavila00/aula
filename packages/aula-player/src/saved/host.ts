// The videos of the page, in its paint worker.
//
// `aula build` and `aula build-cloud` drew each chapter with each voice (crates/aula-runtime/src/checking/saving.rs). The file of the
// times of a video by a voice has all that the player shows of it but the scenes, the pictures and the sound. So the
// timeline, the captions, the text of the article and the length are there after one small file. The loader (loader.ts)
// loads the rest around the position, and makes the sound: from files, or with the voice of the page. The article and the slides read
// the scenes that they show.

import { type FileStore, keptFile, keptResponse, type Voice } from "@beff/aula-voice/prepared";
import type { Capabilities, Capability } from "@beff/diy";
import {
  type AssetsCapability,
  type BedMix,
  fault,
  getSamplerMemoized,
  once,
  type RunStorageCapability,
  type SamplerModule,
  type SceneFile,
  type Time,
} from "aula-engine";
import type { ClockCapability, HttpCapability } from "aula-engine/capability";
import type { ChapterTimes, PlayerVideo, VideoTimes } from "aula-contract";
import { settled } from "aula-contract/either";

import { getScenesMemoized, paintPicture, paintStill, slideChapter } from "../render/render-task.ts";
import { type PageStart, videoOf } from "../page-start.ts";
import type { BitmapsCapability } from "../render/bitmaps.ts";
import type { ScreenCapability } from "../render/screen-gate.ts";
import { getTimesMemoized, readScene, type TimesFile } from "./files.ts";
import { type VideoLoader, videoLoader } from "./loader.ts";
import type { FromVideos, ToVideos } from "./protocol.ts";
import type { LoadedChapter, Place, PlayedVideo, VideoState } from "./state.ts";
import { statePost } from "./state-post.ts";

/** The copies of the files of a host that the browser keeps (`keptFile` of @beff/aula-voice). */
type KeptFilesCapability = Capability<"kept", FileStore>;

/** The bag of the paint worker. */
export type PaintIo =
  | AssetsCapability
  | BitmapsCapability
  | ClockCapability
  | HttpCapability
  | KeptFilesCapability
  | RunStorageCapability
  | ScreenCapability;

/** The start of a video. */
const START: Time = { sample: 0, seconds: 0 };

/** The timeline of the video with the times `times`, as the player reads it. The module of the sampler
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
  /** Each chapter whose scene is loaded: the scene, and what the page shows. */
  shown: Map<number, { scene: SceneFile; chapter: LoadedChapter }>;
}

/** What the videos have besides the bag. */
export interface VideosOptions {
  /** The start of the page. */
  start: PageStart;
  /** The voice of the page. Null: each sound is a file. */
  voice: Voice | null | undefined;
  /** The absolute URL of each stem of the music, by its SHA-256. */
  stems: ReadonlyMap<string, string>;
  /** Posts a message to the page. */
  post: (message: FromVideos, transfer: Transferable[]) => void;
}

/** The videos of the page. Give it each message of the page. */
export function videosHost(
  capabilities: Capabilities<PaintIo>,
  { start, voice, stems, post }: VideosOptions,
): (message: ToVideos) => void {
  const states = statePost(post);
  /** The scenes of the last state that went to the page, by their numbers: the render task paints them. */
  const scenes = getScenesMemoized(capabilities);
  /** The number of the last scene. */
  let last = 0;
  /** The voice that the viewer picked: null for the initial narrator. */
  let picked: string | null | undefined = null;
  let rate: number | null | undefined = null;
  let mix: BedMix | null | undefined = null;
  let speed = 1;
  let place: Place = { chapter: 0, seconds: 0 };
  /** The video that the page watches, with the number of the watch: null before the first one. */
  let watched: { watch: number; name: string } | null | undefined = null;
  let open: Open | null | undefined = null;
  /** The chapters of the voice before a change of it: the player shows each one until the new one is loaded. */
  let held: (LoadedChapter | undefined | null)[] = [];
  /** The number of the scene of the thumbnail of the watched video, when it is loaded. */
  let cover: number | null | undefined = null;
  /** The scene of the last still, by its name: the article asks for the stills of a chapter one after the other. */
  let article: { name: string; scene: Promise<SceneFile> } | null | undefined = null;
  /** The number of the last `load`: an older one that ends is dropped. */
  let loads = 0;

  /** The WAV file of a stem of the music. */
  const stem = (sha256: string): Promise<Uint8Array> => {
    const url = stems.get(sha256) ?? fault(`the site has no file of the music (${sha256})`, "build the site again");
    return keptFile(
      capabilities.kept,
      { url, sha256 },
      keptResponse(capabilities.kept, url, (from) => capabilities.http(from)),
    );
  };
  const voiceOf = (video: PlayerVideo): string => picked ?? video.narrator;
  /** The times of the video `name` by the voice of the setting. */
  const timesOf = (name: string): Promise<TimesFile> => {
    const { files, player } = videoOf(start, name);
    const spoken = voiceOf(player);
    const file = player.times[spoken] ?? fault(`no times of ${name} by ${spoken}`, "build the site again");
    return getTimesMemoized(capabilities, files, file);
  };
  /** The chapter `chapter` of the video `name`: 0 is the title card. */
  const chapterOf = async (name: string, chapter: number): Promise<ChapterTimes> =>
    (await timesOf(name)).times.chapters[chapter] ?? fault(`${name} has no chapter ${String(chapter)}`, "report it");
  /** The scene `scene` of the video `name`. */
  const read = (name: string, scene: ChapterTimes["scene"]): Promise<SceneFile> =>
    readScene(capabilities, videoOf(start, name).files, scene);

  /** Chapter `index` as the page shows it: loaded, held from the voice before, or not there. */
  const chapterNow = ({ loader, shown, times }: Open, index: number): LoadedChapter | null | undefined => {
    const scene = loader.scene(index);
    const chapter = times.chapters[index];
    if (scene == null || chapter == null) {
      shown.delete(index);
      return held[index];
    }
    const known = shown.get(index);
    if (known?.scene === scene) return known.chapter;
    const { width, height, background } = chapter;
    const made: LoadedChapter = { scene: ++last, width, height, background, stale: false };
    scenes.set(made.scene, scene);
    shown.set(index, { scene, chapter: made });
    return made;
  };

  /** Posts `state` to the page, and drops the scenes that are not in it. */
  const send = (watch: number, state: VideoState): void => {
    const kept = new Set([cover, ...state.chapters.map((chapter) => chapter?.scene)]);
    for (const id of scenes.keys()) if (!kept.has(id)) scenes.delete(id);
    states.send(watch, state);
  };

  /** Posts the state of the open video. Before the times came, it has no chapter. During a change of the voice, the page
   * keeps the state that it has. */
  const changed = (): void => {
    if (watched == null || (open == null && held.length > 0)) return;
    const player = { place: { ...place }, speed };
    if (open == null) {
      const video = { sampleRate: 1, end: START, chapters: [], outlines: new Int32Array() };
      const empty = {
        timeline: [],
        duration: 0,
        paragraphs: [],
        chapters: [],
        pieces: [],
        markdown: "",
        thumbnail: null,
      };
      send(watched.watch, { ...player, ...empty, working: true, video, voice: "", theme: null });
      return;
    }
    const { loader, times, video, voice: spoken } = open;
    const state: VideoState = {
      ...player,
      working: loader.working(),
      video,
      timeline: times.chapters.map(({ title }, i) => ({ title, start: video.chapters[i]?.start.seconds ?? 0 })),
      duration: video.end.seconds,
      voice: spoken,
      theme: { language: times.language, captions: times.captions, notice: times.notice },
      paragraphs: times.chapters.map(({ paragraphs }) => paragraphs.map(({ text }) => text)),
      markdown: times.markdown,
      chapters: times.chapters.map((_, index) => (open == null ? null : chapterNow(open, index))),
      thumbnail: cover,
      pieces: loader.pieces(),
    };
    send(watched.watch, state);
  };

  /** The second of the video at the position of the player. */
  const position = (video: PlayedVideo): number => {
    const chapter = video.chapters[place.chapter] ?? { start: START, end: video.end };
    return Math.min(chapter.start.seconds + Math.max(place.seconds, 0), chapter.end.seconds);
  };

  /** Loads the watched video by the voice of the setting, in place of the open one. */
  const load = async (): Promise<void> => {
    if (watched == null) return;
    const { name } = watched;
    const { files, player } = videoOf(start, name);
    const spoken = voiceOf(player);
    if (open?.voice === spoken) {
      open.loader.place(position(open.video));
      changed();
      return;
    }
    const number = ++loads;
    if (open != null) {
      const before = open;
      held = before.times.chapters.map((_, index) => {
        const chapter = chapterNow(before, index);
        return chapter && { ...chapter, stale: true };
      });
      before.loader[Symbol.dispose]();
    }
    open = null;
    const [file, module] = await Promise.all([timesOf(name), getSamplerMemoized(capabilities)]);
    if (number !== loads) return;
    const { times } = file;
    const video = playedVideo(module, times);
    const { seconds } = video.end;
    const tell = (): void => {
      if (number === loads) changed();
    };
    const loader = videoLoader(capabilities, module, files, file, seconds, position(video), voice, stem, tell);
    if (speed !== 1) loader.speed(speed);
    if (rate != null) loader.rate(rate);
    if (mix != null) loader.mix(mix);
    open = { voice: spoken, times, video, loader, shown: new Map() };
    changed();
  };

  /** The slides of a chapter: the render task gets its scenes under `key`, and the page gets what it shows. */
  const slides = async ({ id, name, chapter, key }: Extract<ToVideos, { kind: "slides" }>): Promise<void> => {
    const { scene, slideTexts, cardSeconds, paragraphs } = await chapterOf(name, chapter);
    const [picture, texts] = await Promise.all([read(name, scene), slideTexts == null ? null : read(name, slideTexts)]);
    slideChapter(capabilities, { key, scene: picture, texts });
    post({ kind: "slided", id, slides: { key, cardSeconds, paragraphs } }, []);
  };

  /** The still of a paragraph, for the article. */
  const still = async ({ id, name, chapter, paragraph }: Extract<ToVideos, { kind: "still" }>): Promise<void> => {
    const { scene, paragraphs } = await chapterOf(name, chapter + 1);
    const shows =
      paragraphs[paragraph] ??
      fault(`chapter ${String(chapter + 1)} of ${name} has no paragraph ${String(paragraph + 1)}`, "report it");
    if (article?.name !== scene.scene.name) article = { name: scene.scene.name, scene: read(name, scene) };
    const picture = await paintStill(capabilities, await article.scene, shows.stillSeconds);
    post({ kind: "stilled", id, still: { picture, alt: shows.alt } }, []);
  };

  /** The thumbnail of the next video, for the end of this one. A scene that does not load is no error of the page: the viewer
   * watches this video. */
  const picture = async ({ id, files, thumbnail, width }: Extract<ToVideos, { kind: "picture" }>): Promise<void> => {
    const scene = await once(capabilities, `next:${files}${thumbnail.scene.name}`, () =>
      settled(readScene(capabilities, files, thumbnail)),
    );
    if (scene._tag === "Left") {
      post({ kind: "pictured", id, next: null }, []);
      return;
    }
    const next = await paintPicture(capabilities, scene.right, width);
    post({ kind: "pictured", id, next }, [next.picture]);
  };

  /** Loads the scene of the thumbnail of the watched video `name`, and keeps it for the next watch. */
  const loadCover = async (name: string): Promise<void> => {
    const scene = await once(capabilities, `thumbnail:${name}`, () =>
      read(name, videoOf(start, name).player.thumbnail),
    );
    if (watched?.name !== name || cover != null) return;
    cover = ++last;
    scenes.set(cover, scene);
    changed();
  };

  return (message) => {
    switch (message.kind) {
      case "add":
        start.videos.set(message.video.player.localId, message.video);
        return;
      case "watch":
        states.start();
        if (watched?.name !== message.name) {
          open?.loader[Symbol.dispose]();
          open = null;
          held = [];
          cover = null;
          place = { chapter: 0, seconds: 0 };
        }
        watched = { watch: message.watch, name: message.name };
        changed();
        void load();
        if (cover == null) void loadCover(message.name);
        return;
      case "seek":
        if (watched?.name !== message.name) return;
        place = message.place;
        open?.loader.place(position(open.video));
        changed();
        return;
      case "voice":
        picked = message.voice;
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
      case "still":
        void still(message);
        return;
      case "slides":
        void slides(message);
        return;
      case "picture":
        void picture(message);
        return;
      case "mix":
        mix = message.mix;
        open?.loader.mix(mix);
        changed();
        return;
    }
  };
}
