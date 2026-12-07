// The page's side of the build worker (build-worker.ts): the build of the videos as the player
// sees it (`BuildLike`), the port to the narrator worker, and the answers to the worker's
// questions about the workspace's files.
//
// The worker posts the state of the build after each change, with only the new drawings and the
// new cue sounds: the page keeps the rest, so a chapter that did not change is the same object,
// and a cue sound that did not change is the same samples (the player loads only what changed). An error in the worker stops the app: the listener throws it to the
// page's error handler (crash.ts), with its stack.

import type { BuildLike, BuildWatcher, BuiltChapter, LottieAnimation, Place, Video } from "@beff/aula-project";
import type { Either } from "@beff/aula-core/errors";
import type { Diagnostic } from "@beff/aula-core/text";

import type { FilesLike } from "../capabilities.ts";
import { ForeignError, placeStack } from "../crash.ts";
import { lottieOf } from "./lottie-parts.ts";
import type { DrawingMessage, FilesAnswer, FilesQuestion, FromBuild, LoadStage, ToBuild } from "./protocol.ts";

/** The part of the build worker that the page uses. */
export interface BuildWorker {
  postMessage(message: ToBuild, transfer: Transferable[]): void;
  addEventListener(type: "message", listener: (event: MessageEvent<FromBuild>) => void): void;
  addEventListener(type: "error", listener: (event: ErrorEvent) => void): void;
  terminate(): void;
}

/** The build in the worker. */
export interface BuildClient {
  build: BuildLike;
  /** Files changed, with the player at `place` of its timeline: the build makes its chapters
   * again, from that chapter on. */
  refresh(place: Place): void;
  /** Stops the build after its request in progress, and drops the states of the current watch: the
   * viewer chose a video that the files do not have yet. */
  halt(): void;
  /** Stops the build for good: an error stopped the app. */
  stop(): void;
  /** Gives the build the port to the narrator worker. */
  narrate(port: MessagePort): void;
}

/** The build in `worker`, over the workspace's files that `files` gives now (null: none).
 * `pause` resolves in a later task of the page: the page can draw and play between two parts of
 * work. `onNarrator` runs once the worker finishes its first project load and is ready for the
 * narrator port. `onStage` gets each step of a project load (esbuild, the engine, the project). */
export function buildClient(
  worker: BuildWorker,
  files: () => FilesLike | null,
  pause: () => Promise<void>,
  onNarrator: () => void,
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

  /** Takes a state of the build: it parses the Lottie of each new drawing, a part in each task
   * (lottie-parts.ts), then gives the state to the watcher. */
  const take = async (message: Extract<FromBuild, { kind: "state" }>): Promise<void> => {
    const drawn: [number, DrawingMessage | undefined, LottieAnimation | undefined][] = [];
    for (const [index, drawing] of message.drawings) {
      // A state of a watch before the current one: the page does not parse it. So a click on
      // another video does not wait for the drawings of the video before it.
      if (message.watch !== watch) return;
      if (!drawing) {
        drawn.push([index, undefined, undefined]);
        continue;
      }
      drawn.push([index, drawing, await lottieOf(drawing.lottie, pause)]);
      // The player loads the chapter in a task of its own.
      await pause();
    }
    if (message.watch !== watch || !watcher) return;
    chapters.length = message.count;
    for (const [index, drawing, animation] of drawn) {
      if (!drawing || !animation) {
        chapters[index] = undefined;
        continue;
      }
      const old = chapters[index];
      const { lottie: _, cues, ...rest } = drawing;
      chapters[index] = {
        ...rest,
        animation,
        cues: cues.map(({ at, length, keep, music }) => ({
          at,
          length,
          samples: keep === null ? undefined : old?.cues[keep]?.samples,
          ...(music ? { music } : {}),
        })),
      };
    }
    for (const sound of message.sounds) {
      const chapter = chapters[sound.chapter];
      if (!chapter) continue;
      const cues = chapter.cues.map((cue, i) => (i === sound.cue ? { ...cue, samples: sound.samples } : cue));
      chapters[sound.chapter] = { ...chapter, cues };
    }
    // Timing warnings are not on the page: `aula check` and `aula preview` print them.
    watcher.changed({ ...message.state, warnings: [], chapters: [...chapters] });
  };
  /** The states that the page took, in order. */
  let taken = Promise.resolve();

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
        // In the order of the states: a state waits until the Lottie of the states before it is
        // parsed.
        taken = taken.then(() => take(message));
        return;
      case "files":
        void answer(message.tree, message.question).then((reply) => {
          post({ kind: "files", id: message.id, answer: reply });
        });
        return;
      case "narrator":
        onNarrator();
        return;
      case "stage":
        onStage(message.stage);
        return;
      case "error":
        worker.terminate();
        throw new ForeignError(message.message, message.stack);
    }
  });
  // A worker that did not load: no stack, only its place.
  worker.addEventListener("error", (event) => {
    event.preventDefault();
    worker.terminate();
    throw new ForeignError(
      `the build stopped: ${event.message || "its worker did not load"}`,
      placeStack(event.filename, event.lineno, event.colno),
    );
  });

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
    halt: () => {
      watch++;
      watcher = null;
      post({ kind: "halt" });
    },
    stop: () => {
      watcher = null;
      worker.terminate();
    },
    narrate: (port) => {
      post({ kind: "narrator", port }, [port]);
    },
  };
}
