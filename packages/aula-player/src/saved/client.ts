// The page's side of the videos in its paint worker (host.ts), on the port that the task `open` got.
//
// The worker posts the state of the watched video after each change, with only the pieces of the sound that changed: the
// page keeps the rest, so a piece that did not change has the same samples (the player loads only what changed).

import type { SavedScene } from "aula-contract";
import type { BedMix } from "aula-engine";

import type { PageVideo } from "../page-start.ts";
import type { ChapterSlidesMeta, FromVideos, NextPicture, ParagraphStill, ToVideos } from "./protocol.ts";
import type { HeardPiece, Place, VideoState } from "./state.ts";

/** The page's port to the videos. */
export interface VideosPort {
  postMessage(message: ToVideos): void;
  addEventListener(type: "message", listener: (event: MessageEvent<FromVideos>) => void): void;
  start(): void;
  close(): void;
}

/** The videos in the paint worker. */
export interface Videos {
  /** Adds a video to those of the start of the page. */
  add(video: PageVideo): void;
  /** Loads `name`, and gives its state to `changed` at once, then after each change, until the next watch. The files and
   * the sound of the video before it are dropped. */
  watch(name: string, changed: (state: VideoState) => void): void;
  /** The position is at `place`, on the timeline of the player: after a seek, and one time for
   * each second of play. The worker loads the files and makes the sound from there. */
  seek(name: string, place: Place): void;
  /** The videos play the voice `voice`, with the player at `place`. */
  voice(voice: string, place: Place): void;
  /** The rate of the player's sound, at its first play (`SoundOutput.rate`). */
  rate(rate: number): void;
  /** The speed of the player (#1151). */
  speed(speed: number): void;
  /** The mix of the music of the viewer (#1115). */
  mix(mix: BedMix): void;
  /** The still of paragraph `paragraph` of chapter `chapter` (0: the first after the title card) of the video
   * `name`, for its article (#1265). */
  still(name: string, chapter: number, paragraph: number): Promise<ParagraphStill>;
  /** What the page shows of the slides of timeline chapter `chapter` (0: the title card) of
   * the video `name`, for its slides page (#1262), under `key` in the render task. */
  slides(name: string, chapter: number, key: string): Promise<ChapterSlidesMeta>;
  /** The thumbnail `thumbnail` of the next video, whose files are in the folder `files`, `width` pixels wide.
   * Null: its scene did not load. */
  picture(files: string, thumbnail: SavedScene, width: number): Promise<NextPicture | null | undefined>;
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
  /** The pieces of the sound, by their index. */
  let pieces = new Map<number, HeardPiece>();
  const stills = questions<ParagraphStill>();
  const slides = questions<ChapterSlidesMeta>();
  const pictures = questions<NextPicture | null | undefined>();

  /** Takes a state, then gives it to the player. A state of a watch before the
   * current one is dropped: a click on another video does not wait for the video before it. */
  const take = (message: Extract<FromVideos, { kind: "state" }>): void => {
    if (message.watch !== watch || changed == null) return;
    const heard = message.pieces.map((piece) => {
      const known = typeof piece === "number" ? pieces.get(piece) : piece;
      if (known == null) throw new Error("the worker kept a piece of the sound that the page does not have");
      return known;
    });
    pieces = new Map(heard.map((piece) => [piece.index, piece]));
    changed({ ...message.state, pieces: heard });
  };

  port.addEventListener("message", ({ data }) => {
    switch (data.kind) {
      case "state":
        take(data);
        return;
      case "stilled":
        stills.answer(data.id, data.still);
        return;
      case "slided":
        slides.answer(data.id, data.slides);
        return;
      case "pictured":
        pictures.answer(data.id, data.next);
        return;
    }
  });
  port.start();

  return {
    add: (video) => {
      port.postMessage({ kind: "add", video });
    },
    watch: (name, listener) => {
      watch++;
      changed = listener;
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
    still: (name, chapter, paragraph) =>
      stills.ask((id) => {
        port.postMessage({ kind: "still", id, name, chapter, paragraph });
      }),
    slides: (name, chapter, key) =>
      slides.ask((id) => {
        port.postMessage({ kind: "slides", id, name, chapter, key });
      }),
    picture: (files, thumbnail, width) =>
      pictures.ask((id) => {
        port.postMessage({ kind: "picture", id, files, thumbnail, width });
      }),
    stop: () => {
      changed = null;
      port.close();
    },
  };
}
