// The page's side of the build (build-task.ts, on its worker of the pool): the build of the videos
// as the player sees it (`BuildLike`), and the answers to the build's questions about the
// repository's files, on the port that the build task got.
//
// The worker posts the state of the build after each change, with only the chapters that changed,
// and in them only a new scene and a new audio: the page keeps the rest, so a chapter that did
// not change is the same object, and an audio that did not change is the same samples (the player
// loads only what changed). An error of the build stops its worker: the pool gives it to the page's
// error handler (crash.ts), with its stack.

import type { BuildLike, BuildWatcher, BuiltChapter, Place, SoundPiece, Tuning } from "aula-project";
import type { VoiceChoice } from "aula-voice";

import type { FilesLike } from "../capabilities.ts";
import type {
  ChapterSlidesMeta,
  ChapterStills,
  Thumbnailed,
  FilesAnswer,
  FilesQuestion,
  FromBuild,
  LoadStage,
  ToBuild,
} from "./protocol.ts";

/** The page's port to the build. */
export interface BuildPort {
  postMessage(message: ToBuild, transfer: Transferable[]): void;
  addEventListener(type: "message", listener: (event: MessageEvent<FromBuild>) => void): void;
  start(): void;
  close(): void;
}

/** The build in the worker. */
export interface BuildClient {
  build: BuildLike;
  /** The player's setting of the voice is now `voices`, with the player at `place`: the build makes
   * the video again with the new effective voice. */
  voices(voices: VoiceChoice, place: Place): void;
  /** The rate of the player's sound, at its first play (`AudioLike.rate`): the build mixes each
   * chapter at it. */
  rate(rate: number): void;
  /** The speed of the player (#1151): the build mixes each chapter at it. */
  speed(speed: number): void;
  /** The player's pauses and mix are now `tuning` (#1115), with the player at `place`: the build
   * makes the video again with them. */
  tune(tuning: Tuning, place: Place): void;
  /** The stills of chapter `chapter` (0: the first after the title card) of the video `name`, for
   * its article (#1265). */
  stills(name: string, chapter: number): Promise<ChapterStills | null | undefined>;
  /** What the page shows of the slides of timeline chapter `chapter` (0: the title card) of
   * the video `name`, for its slides page (#1262), under `key` in the render worker: the
   * chapter's scene and text scenes go from the build worker to the render worker direct
   * (#1324), and only this metadata comes back to the page. */
  slides(name: string, chapter: number, key: string): Promise<ChapterSlidesMeta | null | undefined>;
  /** The thumbnail of the video `name`, from the entry file of the bundle. */
  thumbnail(name: string): Promise<Thumbnailed>;
  /** Stops the build for good: an error stopped the app. */
  stop(): void;
}

/** The build at the other end of `worker`, over the repository's files that `files` gives
 * (null: none). `onStage` gets each step of a project load (the engine, the project). */
export function buildClient(
  worker: BuildPort,
  files: () => FilesLike | null | undefined,
  onStage: (stage: LoadStage) => void,
): BuildClient {
  const post = (message: ToBuild, transfer: Transferable[]): void => {
    worker.postMessage(message, transfer);
  };
  /** The number of the current watch, and its watcher. */
  let watch = 0;
  let watcher: BuildWatcher | null | undefined = null;
  let chapters: (BuiltChapter | undefined | null)[] = [];
  /** The pieces of the final sound of a prebuilt voice, by their index. */
  let pieces = new Map<number, SoundPiece>();
  /** The requests of stills that wait for their answer, by their id. */
  let stilling = 0;
  const stilled = new Map<number, (stills: ChapterStills | null | undefined) => void>();
  /** The requests of slides that wait for their answer, by their id. */
  let sliding = 0;
  const slided = new Map<number, (slides: ChapterSlidesMeta | null | undefined) => void>();
  /** The requests of thumbnails that wait for their answer, by their id. */
  let thumbnailing = 0;
  const thumbnailed = new Map<number, (found: Thumbnailed) => void>();

  const answer = async (question: FilesQuestion): Promise<FilesAnswer> => {
    const now = files();
    if (question.kind === "videos") return { kind: "videos", result: now ? await now.videos() : null };
    if (now == null) throw new Error(`the page has no files: no ${question.path} of the video ${question.video}`);
    const read = await now.file(question.video, question.path);
    if (read._tag === "Left") throw read.left;
    return { kind: "file", bytes: read.right };
  };

  /** Takes a state of the build, then gives it to the watcher. A state of a watch before the
   * current one is dropped: a click on another video does not wait for the video before it. */
  const take = (message: Extract<FromBuild, { kind: "state" }>): void => {
    if (message.watch !== watch || !watcher) return;
    chapters.length = message.count;
    for (const [index, chapter] of message.chapters) {
      if (!chapter) {
        chapters[index] = undefined;
        continue;
      }
      const old = chapters[index];
      const { scene, sound, ...rest } = chapter;
      const shown = scene ?? old?.scene;
      if (!shown) throw new Error(`the build kept the scene of chapter ${String(index)}, and the page has none`);
      chapters[index] = {
        ...rest,
        scene: shown,
        sound: sound === "kept" ? old?.sound : sound,
      };
    }
    const heard = message.pieces?.map((piece) => {
      const known = typeof piece === "number" ? pieces.get(piece) : piece;
      if (!known) throw new Error(`the build kept piece ${String(piece)} of the sound, and the page has none`);
      return known;
    });
    pieces = new Map(heard?.map((piece) => [piece.index, piece]));
    // Timing warnings are not on the page: `aula check` and `aula preview` print them.
    watcher.changed({ ...message.state, warnings: [], chapters: [...chapters], pieces: heard });
  };

  worker.addEventListener("message", (event) => {
    const message = event.data;
    switch (message.kind) {
      case "state":
        take(message);
        return;
      case "files":
        // A site list that does not decode rejects here and goes up as an unhandled rejection, to the
        // page's one handler (services.ts), which stops the app with the reload screen: this
        // question then gets no answer, as the work has stopped.
        void answer(message.question).then((reply) => {
          post({ kind: "files", id: message.id, answer: reply }, []);
        });
        return;
      case "stage":
        onStage(message.stage);
        return;
      case "stilled":
        stilled.get(message.id)?.(message.stills);
        stilled.delete(message.id);
        return;
      case "slided":
        slided.get(message.id)?.(message.slides);
        slided.delete(message.id);
        return;
      case "thumbnailed":
        thumbnailed.get(message.id)?.({ scene: message.scene, problem: message.problem });
        thumbnailed.delete(message.id);
        return;
    }
  });
  worker.start();

  return {
    build: {
      watch: (name, watching) => {
        watch++;
        watcher = watching;
        chapters = [];
        pieces = new Map();
        post({ kind: "watch", watch, name }, []);
      },
      seek: (name, place) => {
        post({ kind: "seek", name, place }, []);
      },
      playing: (playing) => {
        post({ kind: "playing", playing }, []);
      },
    },
    voices: (voices, place) => {
      post({ kind: "voices", voices, place }, []);
    },
    rate: (rate) => {
      post({ kind: "rate", rate }, []);
    },
    speed: (speed) => {
      post({ kind: "speed", speed }, []);
    },
    tune: (tuning, place) => {
      post({ kind: "tune", tuning, place }, []);
    },
    stills: (name, chapter) => {
      const id = stilling++;
      const { promise, resolve } = Promise.withResolvers<ChapterStills | null | undefined>();
      stilled.set(id, resolve);
      post({ kind: "stills", id, name, chapter }, []);
      return promise;
    },
    thumbnail: (name) => {
      const id = thumbnailing++;
      const { promise, resolve } = Promise.withResolvers<Thumbnailed>();
      thumbnailed.set(id, resolve);
      post({ kind: "thumbnail", id, name }, []);
      return promise;
    },
    slides: (name, chapter, key) => {
      const id = sliding++;
      const { promise, resolve } = Promise.withResolvers<ChapterSlidesMeta | null | undefined>();
      slided.set(id, resolve);
      post({ kind: "slides", id, name, chapter, key }, []);
      return promise;
    },
    stop: () => {
      watcher = null;
      worker.close();
    },
  };
}
