// The page's side of the build (build-task.ts, on its worker of the pool): the build of the videos
// as the player sees it (`BuildLike`), and the answers to the build's questions about the
// workspace's files, on the port that the build task got.
//
// The worker posts the state of the build after each change, with only the chapters that changed,
// and in them only a new scene and a new audio: the page keeps the rest, so a chapter that did
// not change is the same object, and an audio that did not change is the same samples (the player
// loads only what changed). An error of the build stops its worker: the pool gives it to the page's
// error handler (crash.ts), with its stack.

import type { BuildLike, BuildWatcher, BuiltChapter, Place, Tuning } from "aula-site";
import type { VoiceChoice } from "aula-voice";
import type { Diagnostic } from "aula-engine";

import type { FilesLike } from "../capabilities.ts";
import type {
  ChapterSlidesMeta,
  ChapterStills,
  Thumbnailed,
  FilesAnswer,
  FilesQuestion,
  FromBuild,
  LoadStage,
  ShownDiagnostic,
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
  /** `diagnostics` with their texts (`shown`): the diagnostics of a site bundle that is a Left. */
  shown(diagnostics: Diagnostic[]): Promise<ShownDiagnostic[]>;
  /** Files changed, with the player at `place` of its timeline: the build makes its chapters
   * again, from that chapter on. */
  refresh(place: Place): void;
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

/** The build at the other end of `worker`, over the workspace's files that `files` gives now
 * (null: none). `onStage` gets each step of a project load (the engine, the project). */
export function buildClient(
  worker: BuildPort,
  files: () => FilesLike | null | undefined,
  onStage: (stage: LoadStage) => void,
): BuildClient {
  const post = (message: ToBuild, transfer: Transferable[]): void => {
    worker.postMessage(message, transfer);
  };
  let asked = 0;
  const texts = new Map<number, (diagnostics: ShownDiagnostic[]) => void>();
  /** The files snapshot bound to each load id, so a load in progress reads one set of files. */
  const trees = new Map<number, FilesLike | null | undefined>();
  /** The number of the current watch, and its watcher. */
  let watch = 0;
  let watcher: BuildWatcher | null | undefined = null;
  let chapters: (BuiltChapter | undefined | null)[] = [];
  /** The requests of stills that wait for their answer, by their id. */
  let stilling = 0;
  const stilled = new Map<number, (stills: ChapterStills | null | undefined) => void>();
  /** The requests of slides that wait for their answer, by their id. */
  let sliding = 0;
  const slided = new Map<number, (slides: ChapterSlidesMeta | null | undefined) => void>();
  /** The requests of thumbnails that wait for their answer, by their id. */
  let thumbnailing = 0;
  const thumbnailed = new Map<number, (found: Thumbnailed) => void>();

  const snapshot = (tree: number): FilesLike | null | undefined => {
    if (!trees.has(tree)) {
      for (const old of trees.keys()) if (old < tree - 4) trees.delete(old);
      trees.set(tree, files());
    }
    return trees.get(tree);
  };

  const answer = async (tree: number, question: FilesQuestion): Promise<FilesAnswer> => {
    const now = snapshot(tree);
    if (question.kind === "bundle") return { kind: "bundle", result: now ? await now.bundle() : null };
    if (question.kind === "hosted") {
      if (!now) throw new Error(`the page has no site files: no URL of the hosted file ${question.name}`);
      return { kind: "hosted", url: await now.hostedUrl(question) };
    }
    return { kind: "bytes", bytes: now ? await now.bytes(question.path) : null };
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
    // Timing warnings are not on the page: `aula check` and `aula preview` print them.
    watcher.changed({ ...message.state, warnings: [], chapters: [...chapters] });
  };

  worker.addEventListener("message", (event) => {
    const message = event.data;
    switch (message.kind) {
      case "shown":
        texts.get(message.id)?.(message.diagnostics);
        texts.delete(message.id);
        return;
      case "state":
        take(message);
        return;
      case "files":
        // A stale site bundle (#1314) rejects here and goes up as an unhandled rejection, to the
        // page's one handler (services.ts), which stops the app with the reload screen: this
        // question then gets no answer, as the work has stopped.
        void answer(message.tree, message.question).then((reply) => {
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
    shown: (diagnostics) => {
      const id = asked++;
      const { promise, resolve } = Promise.withResolvers<ShownDiagnostic[]>();
      texts.set(id, resolve);
      post({ kind: "show", id, diagnostics }, []);
      return promise;
    },
    build: {
      watch: (name, watching) => {
        watch++;
        watcher = watching;
        chapters = [];
        post({ kind: "watch", watch, name }, []);
      },
      seek: (name, place) => {
        post({ kind: "seek", name, place }, []);
      },
      playing: (playing) => {
        post({ kind: "playing", playing }, []);
      },
    },
    refresh: (place) => {
      post({ kind: "refresh", place }, []);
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
