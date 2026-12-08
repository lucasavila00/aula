// The page's side of the build (build-task.ts, on its worker of the pool): the build of the videos
// as the player sees it (`BuildLike`), and the answers to the build's questions about the
// workspace's files, on the port that the build task got.
//
// The worker posts the state of the build after each change, with only the chapters that changed,
// and in them only a new scene and a new audio: the page keeps the rest, so a chapter that did
// not change is the same object, and an audio that did not change is the same samples (the player
// loads only what changed). An error of the build stops its worker: the pool gives it to the page's
// error handler (crash.ts), with its stack.

import type { BuildLike, BuildWatcher, BuiltChapter, Place, Video, VoiceChoice } from "@beff/aula-project";
import type { Either } from "@beff/aula-core/errors";
import type { Diagnostic } from "@beff/aula-core/text";

import type { FilesLike } from "../capabilities.ts";
import type { FilesAnswer, FilesQuestion, FromBuild, LoadStage, ToBuild } from "./protocol.ts";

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
  /** Files changed, with the player at `place` of its timeline: the build makes its chapters
   * again, from that chapter on. */
  refresh(place: Place): void;
  /** The player's setting of the voice is now `voices`, with the player at `place`: the build makes
   * the video again with the new effective voice. */
  voices(voices: VoiceChoice, place: Place): void;
  /** Stops the build after its request in progress, and drops the states of the current watch: the
   * viewer chose a video that the files do not have yet. */
  halt(): void;
  /** Stops the build for good: an error stopped the app. */
  stop(): void;
}

/** The build at the other end of `worker`, over the workspace's files that `files` gives now
 * (null: none). `onStage` gets each step of a project load (esbuild, the engine, the project). */
export function buildClient(
  worker: BuildPort,
  files: () => FilesLike | null,
  onStage: (stage: LoadStage) => void,
): BuildClient {
  const post = (message: ToBuild, transfer: Transferable[] = []): void => {
    worker.postMessage(message, transfer);
  };
  let asked = 0;
  const lists = new Map<number, (videos: Either<Diagnostic[], Video[]>) => void>();
  /** The files snapshot bound to each load id so an in-flight load never mixes files from two
   * sources when the viewer opens a zip or folder. */
  const trees = new Map<number, FilesLike | null>();
  /** The number of the current watch, and its watcher. */
  let watch = 0;
  let watcher: BuildWatcher | null = null;
  let chapters: (BuiltChapter | undefined)[] = [];

  const snapshot = (tree: number): FilesLike | null => {
    if (!trees.has(tree)) {
      for (const old of trees.keys()) if (old < tree - 4) trees.delete(old);
      trees.set(tree, files());
    }
    return trees.get(tree) ?? null;
  };

  const answer = async (tree: number, question: FilesQuestion): Promise<FilesAnswer> => {
    const now = snapshot(tree);
    if (question.kind === "bundle") return { kind: "bundle", result: now ? await now.bundle() : null };
    if (question.kind === "bytes") return { kind: "bytes", bytes: now ? await now.bytes(question.path) : null };
    const source = now?.source;
    if (question.kind === "name") return { kind: "name", name: source ? await source.name() : null };
    if (question.kind === "read") return { kind: "read", text: source ? await source.read(question.path) : null };
    return { kind: "list", names: source ? await source.list(question.folder) : [] };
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
      case "listed": {
        const resolve = lists.get(message.id);
        lists.delete(message.id);
        resolve?.(message.videos);
        return;
      }
      case "state":
        take(message);
        return;
      case "files":
        void answer(message.tree, message.question).then((reply) => {
          post({ kind: "files", id: message.id, answer: reply });
        });
        return;
      case "stage":
        onStage(message.stage);
        return;
    }
  });
  worker.start();

  return {
    build: {
      list: () => {
        const id = asked++;
        const { promise, resolve } = Promise.withResolvers<Either<Diagnostic[], Video[]>>();
        lists.set(id, resolve);
        post({ kind: "list", id });
        return promise;
      },
      watch: (name, watching) => {
        watch++;
        watcher = watching;
        chapters = [];
        post({ kind: "watch", watch, name });
      },
      seek: (name, place) => {
        post({ kind: "seek", name, place });
      },
    },
    refresh: (place) => {
      post({ kind: "refresh", place });
    },
    voices: (voices, place) => {
      post({ kind: "voices", voices, place });
    },
    halt: () => {
      watch++;
      watcher = null;
      post({ kind: "halt" });
    },
    stop: () => {
      watcher = null;
      worker.close();
    },
  };
}
