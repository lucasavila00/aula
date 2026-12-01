// The page's side of the build worker (build-worker.ts): the build of the videos as the player
// sees it (`BuildLike`), the narrators that the page makes, and the answers to the worker's
// questions about the workspace's files.
//
// The worker posts the state of the build after each change, with only the chapters that changed:
// the page keeps the others, so a chapter that did not change is the same object (the player
// loads only what changed). An error in the worker stops the app: the listener throws it to the
// page's error handler (crash.ts), with its stack.

import type { BuildLike, BuildWatcher, BuiltChapter, Video } from "@beff/aula-project";
import type { Either } from "@beff/aula/errors";
import type { Diagnostic } from "@beff/aula/text";

import type { FilesLike } from "../capabilities.ts";
import { ForeignError, placeStack } from "../crash.ts";
import type { NarratorBuild, NarratorState } from "../narrator/choice.ts";
import { lottieOf } from "./lottie-parts.ts";
import type { FilesAnswer, FilesQuestion, FromBuild, ToBuild } from "./protocol.ts";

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
  /** Files or the chosen narrator changed: the build makes its chapters again. */
  refresh(): void;
  /** Stops the build for good: an error stopped the app. */
  stop(): void;
  /** Tells the build the player's position when it moved: call it at each animation frame. */
  track(): void;
  narrators: NarratorBuild;
}

/** The player's position moves this many seconds before the page tells the build. */
const STEP = 0.25;

/** The build in `worker`, over the workspace's files that `files` gives now (null: none).
 * `pause` resolves in a later task of the page: the page can draw and play between two parts of
 * work. */
export function buildClient(
  worker: BuildWorker,
  files: () => FilesLike | null,
  pause: () => Promise<void>,
): BuildClient {
  const post = (message: ToBuild, transfer: Transferable[] = []): void => {
    worker.postMessage(message, transfer);
  };
  let asked = 0;
  const lists = new Map<number, (videos: Either<Diagnostic[], Video[]>) => void>();
  /** The number of the current watch, and its watcher. */
  let watch = 0;
  let watcher: BuildWatcher | null = null;
  let chapters: (BuiltChapter | undefined)[] = [];
  /** The position that the build has. */
  let told = 0;
  let narrator: ((key: string, state: NarratorState) => void) | null = null;

  const answer = async (question: FilesQuestion): Promise<FilesAnswer> => {
    const now = files();
    if (question.kind === "name") return { kind: "name", name: now ? await now.name() : null };
    if (question.kind === "read") return { kind: "read", text: now ? await now.read(question.path) : null };
    return { kind: "list", names: now ? await now.list(question.folder) : [] };
  };

  /** Takes a state of the build: it parses the Lottie of each changed chapter, a part in each
   * task (lottie-parts.ts), then gives the state to the watcher. */
  const take = async (message: Extract<FromBuild, { kind: "state" }>): Promise<void> => {
    const made: [number, BuiltChapter | undefined][] = [];
    for (const [index, chapter] of message.chapters) {
      if (!chapter) {
        made.push([index, undefined]);
        continue;
      }
      const { lottie, ...rest } = chapter;
      made.push([index, { ...rest, animation: await lottieOf(lottie, pause) }]);
      // The player loads the chapter in a task of its own.
      await pause();
    }
    if (message.watch !== watch || !watcher) return;
    chapters.length = message.count;
    for (const [index, chapter] of made) chapters[index] = chapter;
    watcher.changed({ ...message.state, chapters: [...chapters] });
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
        void answer(message.question).then((reply) => {
          post({ kind: "files", id: message.id, answer: reply });
        });
        return;
      case "narrator":
        narrator?.(message.key, message.state);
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
        told = watching.position();
        post({ kind: "position", seconds: told });
        post({ kind: "watch", watch, name });
      },
      seek: (name, seconds) => {
        told = seconds;
        post({ kind: "position", seconds });
        post({ kind: "seek", name, seconds });
      },
    },
    refresh: () => {
      post({ kind: "refresh" });
    },
    stop: () => {
      watcher = null;
      worker.terminate();
    },
    track: () => {
      const now = watcher?.position();
      if (now === undefined || Math.abs(now - told) < STEP) return;
      told = now;
      post({ kind: "position", seconds: now });
    },
    narrators: {
      add: (key, made) => {
        post({ kind: "narrator", key, made }, made.link.kind === "worker" ? [made.link.port] : []);
      },
      choose: (key, note) => {
        post({ kind: "choose", key, note });
      },
      onState: (changed) => {
        narrator = changed;
      },
    },
  };
}
