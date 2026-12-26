// The page's side of the videos in its paint worker (host.ts), on the port that the task `open` got.
//
// The worker posts the state of the watched video after each change, with only the chapters and the pieces of the sound
// that changed: the page keeps the rest, so a chapter that did not change is the same object, and a piece that did not
// change has the same samples (the player loads only what changed).

import type { SceneFile } from "aula-engine";
import type { MusicMix } from "aula-music";

import type { ChapterSlidesMeta, ChapterStills, FromVideos, ToVideos } from "./protocol.ts";
import type { HeardPiece, LoadedChapter, Place, VideoState } from "./state.ts";

/** The page's port to the videos. */
export interface VideosPort {
  postMessage(message: ToVideos): void;
  addEventListener(type: "message", listener: (event: MessageEvent<FromVideos>) => void): void;
  start(): void;
  close(): void;
}

/** The videos in the paint worker. */
export interface Videos {
  /** Loads `name`, and gives its state to `changed` at once, then after each change, until the next watch. The files and
   * the sound of the video before it are dropped. */
  watch(name: string, changed: (state: VideoState) => void): void;
  /** The position is at `place`, on the timeline of the player: after a seek, and one time for
   * each second of play. The worker loads the files and makes the sound from there. */
  seek(name: string, place: Place): void;
  /** The videos play the voice `voice`, with the player at `place`. */
  voice(voice: string, place: Place): void;
  /** The rate of the player's sound, at its first play (`AudioLike.rate`). */
  rate(rate: number): void;
  /** The speed of the player (#1151). */
  speed(speed: number): void;
  /** The mix of the music of the viewer (#1115). */
  mix(mix: MusicMix): void;
  /** The stills of chapter `chapter` (0: the first after the title card) of the video `name`, for
   * its article (#1265). */
  stills(name: string, chapter: number): Promise<ChapterStills | null | undefined>;
  /** What the page shows of the slides of timeline chapter `chapter` (0: the title card) of
   * the video `name`, for its slides page (#1262), under `key` in the render task. */
  slides(name: string, chapter: number, key: string): Promise<ChapterSlidesMeta>;
  /** The scene of the thumbnail of the video `name`. */
  thumbnail(name: string): Promise<SceneFile>;
  /** Stops for good: an error stopped the app. */
  stop(): void;
}

/** The questions of one kind that wait for their answer, by their id. */
function questions<T>() {
  let last = 0;
  const waiting = new Map<number, (value: T) => void>();
  return {
    /** Sends a question with a new id: its answer. */
    ask: (send: (id: number) => void): Promise<T> => {
      const id = last++;
      const { promise, resolve } = Promise.withResolvers<T>();
      waiting.set(id, resolve);
      send(id);
      return promise;
    },
    answer: (id: number, value: T): void => {
      waiting.get(id)?.(value);
      waiting.delete(id);
    },
  };
}

/** The videos at the other end of `port`. */
export function videosClient(port: VideosPort): Videos {
  /** The number of the current watch, and what gets its states. */
  let watch = 0;
  let changed: ((state: VideoState) => void) | null | undefined = null;
  let chapters: (LoadedChapter | undefined | null)[] = [];
  /** The pieces of the sound, by their index. */
  let pieces = new Map<number, HeardPiece>();
  const stills = questions<ChapterStills | null | undefined>();
  const slides = questions<ChapterSlidesMeta>();
  const thumbnails = questions<SceneFile>();

  /** Takes a state, then gives it to the player. A state of a watch before the
   * current one is dropped: a click on another video does not wait for the video before it. */
  const take = (message: Extract<FromVideos, { kind: "state" }>): void => {
    if (message.watch !== watch || changed == null) return;
    chapters.length = message.count;
    for (const [index, chapter] of message.chapters) {
      const scene = chapter?.scene ?? chapters[index]?.scene;
      if (chapter != null && scene == null)
        throw new Error(`the worker kept the scene of chapter ${String(index)}, and the page has none`);
      chapters[index] = chapter == null || scene == null ? undefined : { ...chapter, scene };
    }
    const heard = message.pieces.map((piece) => {
      const known = typeof piece === "number" ? pieces.get(piece) : piece;
      if (known == null) throw new Error("the worker kept a piece of the sound that the page does not have");
      return known;
    });
    pieces = new Map(heard.map((piece) => [piece.index, piece]));
    changed({ ...message.state, chapters: [...chapters], pieces: heard });
  };

  port.addEventListener("message", ({ data }) => {
    switch (data.kind) {
      case "state":
        take(data);
        return;
      case "stilled":
        stills.answer(data.id, data.stills);
        return;
      case "slided":
        slides.answer(data.id, data.slides);
        return;
      case "thumbnailed":
        thumbnails.answer(data.id, data.scene);
        return;
    }
  });
  port.start();

  return {
    watch: (name, listener) => {
      watch++;
      changed = listener;
      chapters = [];
      pieces = new Map();
      port.postMessage({ kind: "watch", watch, name });
    },
    seek: (name, place) => {
      port.postMessage({ kind: "seek", name, place });
    },
    voice: (voice, place) => {
      port.postMessage({ kind: "voice", voice, place });
    },
    rate: (rate) => {
      port.postMessage({ kind: "rate", rate });
    },
    speed: (speed) => {
      port.postMessage({ kind: "speed", speed });
    },
    mix: (mix) => {
      port.postMessage({ kind: "mix", mix });
    },
    stills: (name, chapter) =>
      stills.ask((id) => {
        port.postMessage({ kind: "stills", id, name, chapter });
      }),
    slides: (name, chapter, key) =>
      slides.ask((id) => {
        port.postMessage({ kind: "slides", id, name, chapter, key });
      }),
    thumbnail: (name) =>
      thumbnails.ask((id) => {
        port.postMessage({ kind: "thumbnail", id, name });
      }),
    stop: () => {
      changed = null;
      port.close();
    },
  };
}
