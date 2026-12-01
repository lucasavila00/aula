// The build in the build worker (build-worker.ts is its entry file): the video build of
// @beff/aula-project (`localVideos`) over the page's files, the narrators and the speech store,
// with its state posted to the page. The page asks for each file that the bundle reads
// (protocol.ts).
//
// The page gets a state after each change of the build. A chapter object goes to the page only
// when it changes: the page keeps the others. The samples of a chapter are copied and transferred,
// so the page does not copy them on its thread, and its Lottie goes in parts (lottie-parts.ts).

import { Capabilities } from "@beff/diy";
import type { Either } from "@beff/aula/errors";
import type { Diagnostic } from "@beff/aula/text";
import type { Esbuild, ImportMap } from "@beff/aula-bundle";
import type { SpeechStore, SpeechStoreCapability, StepTimer } from "@beff/aula-narration";
import {
  type BuildState,
  type BuiltChapter,
  type LocalProject,
  loadProjects,
  localVideos,
  type ModulesLike,
  type NarratorCapability,
  type WorkspaceCapability,
  workspaceHost,
} from "@beff/aula-project";

import { httpNarrator, type PostJson } from "../narrator/http.ts";
import { portNarrator } from "../narrator/port.ts";
import { frames } from "./frames.ts";
import { lottieParts } from "./lottie-parts.ts";
import { buildNarrators } from "./narrators.ts";
import {
  type ChapterMessage,
  type FilesAnswer,
  type FilesQuestion,
  type FromBuild,
  shown,
  type ToBuild,
} from "./protocol.ts";

/** What the build worker's entry file gives. */
export interface BuildHostEnv {
  /** Posts a message to the page. */
  post(message: FromBuild, transfer: Transferable[]): void;
  /** esbuild-wasm, started on the first use. */
  esbuild(): Promise<Esbuild>;
  /** Loads the bundles as modules. */
  modules: ModulesLike;
  /** The URLs of the packages that the page provides (`@beff/aula`, `@beff/aula-method`). */
  player: ImportMap;
  store: SpeechStore;
  /** `fetch` for the narration API of the page's server. */
  fetch: PostJson;
  timer: StepTimer;
}

/** The build over the page's files: give it each message of the page. */
export function buildHost(env: BuildHostEnv): (message: ToBuild) => void {
  let asked = 0;
  const answers = new Map<number, (answer: FilesAnswer) => void>();
  const ask = (question: FilesQuestion): Promise<FilesAnswer> => {
    const id = asked++;
    const { promise, resolve } = Promise.withResolvers<FilesAnswer>();
    answers.set(id, resolve);
    env.post({ kind: "files", id, question }, []);
    return promise;
  };
  const files = {
    name: async (): Promise<string | null> => {
      const answer = await ask({ kind: "name" });
      if (answer.kind !== "name") throw new Error(`the page answered ${answer.kind} to a question of the name`);
      return answer.name;
    },
    read: async (path: string): Promise<string | null> => {
      const answer = await ask({ kind: "read", path });
      if (answer.kind !== "read") throw new Error(`the page answered ${answer.kind} to a read of ${path}`);
      return answer.text;
    },
    list: async (folder: string): Promise<string[]> => {
      const answer = await ask({ kind: "list", folder });
      if (answer.kind !== "list") throw new Error(`the page answered ${answer.kind} to a list of ${folder}`);
      return answer.names;
    },
  };
  const projects = async (): Promise<Either<Diagnostic[], LocalProject[]>> => {
    const name = await files.name();
    if (name === null) return { _tag: "Right", right: [] };
    const workspace = { name: () => Promise.resolve(name), read: files.read, list: files.list };
    return loadProjects(workspace, workspaceHost(frames), env.modules, await env.esbuild(), env.player);
  };
  const narrators = buildNarrators({
    open: ({ id, link }) => (link.kind === "server" ? httpNarrator(env.fetch) : portNarrator(id, link.port)),
    timer: env.timer,
    changed: (key, state) => {
      env.post({ kind: "narrator", key, state }, []);
    },
  });
  const built = localVideos(
    Capabilities.create<NarratorCapability | SpeechStoreCapability | WorkspaceCapability>({
      narrator: narrators,
      store: env.store,
      workspace: { projects },
    }),
  );

  /** The player's position, as the page posted it last. */
  let position = 0;
  /** The chapters that the page has of the current watch. */
  let sent: (BuiltChapter | undefined)[] = [];
  const post = (watch: number, { chapters, ...state }: BuildState): void => {
    const changed: [number, ChapterMessage | undefined][] = [];
    const transfer: Transferable[] = [];
    chapters.forEach((chapter, index) => {
      if (chapter === sent[index]) return;
      if (!chapter) {
        changed.push([index, undefined]);
        return;
      }
      const { animation, ...rest } = chapter;
      const samples = chapter.samples.slice();
      transfer.push(samples.buffer);
      changed.push([index, { ...rest, samples, lottie: lottieParts(animation) }]);
    });
    sent = chapters;
    const texts = { ...state, errors: shown(state.errors), warnings: shown(state.warnings) };
    env.post({ kind: "state", watch, state: texts, count: chapters.length, chapters: changed }, transfer);
  };

  return (message) => {
    switch (message.kind) {
      case "list":
        void built.build.list().then((videos) => {
          const listed = videos._tag === "Left" ? { _tag: "Left" as const, left: shown(videos.left) } : videos;
          env.post({ kind: "listed", id: message.id, videos: listed }, []);
        });
        return;
      case "watch":
        sent = [];
        built.build.watch(message.name, {
          changed: (state) => {
            post(message.watch, state);
          },
          position: () => position,
        });
        return;
      case "seek":
        built.build.seek(message.name, message.seconds);
        return;
      case "position":
        position = message.seconds;
        return;
      case "refresh":
        built.refresh();
        return;
      case "files": {
        const answer = answers.get(message.id);
        answers.delete(message.id);
        answer?.(message.answer);
        return;
      }
      case "narrator":
        narrators.add(message.key, message.made);
        return;
      case "choose":
        narrators.choose(message.key, message.note);
        return;
    }
  };
}
