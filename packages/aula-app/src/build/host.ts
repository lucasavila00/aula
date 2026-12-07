// The build in the build worker (build-worker.ts is its entry file): the video build of
// @beff/aula-project (`localVideos`) over the page's workspace and the narrator, with its state
// posted to the page.
//
// `aula site` and `aula web` supply a prebuilt `WorkspaceBundle`, so the build worker loads the
// engine and runs the bundle directly without ever touching `env.bundler()`. Only a project `.zip`
// returns `null` from `bundle()`, triggering the lazy browser `Bundler` (`esbuild-wasm`) to
// produce the exact same `WorkspaceBundle` format.
//
// The page gets a state after each change of the build, with only what changed: the drawing of a
// chapter goes to the page one time, and the sound of a cue one time. A new drawing of a chapter
// tells the page which cue sounds it keeps. The samples of a sound are copied and transferred, so
// the page does not copy them on its thread, and a Lottie goes in parts (lottie-parts.ts).

import { Capabilities } from "@beff/diy";
import type { Either } from "@beff/aula-core/errors";
import { initG2p, loadEngine, loadTex, type MediaSource } from "@beff/aula-core/run";
import type { Diagnostic } from "@beff/aula-core/text";
import type { Bundler, ImportMap, WorkspaceBundle } from "@beff/aula-bundle";
import {
  type BuildState,
  type BuiltChapter,
  listedProjects,
  type LocalProject,
  loadBuiltProjects,
  loadProjects,
  localVideos,
  type ModulesLike,
  type MusicCapability,
  type MusicLike,
  type VoiceCapability,
  type WorkspaceCapability,
  workspaceHost,
} from "@beff/aula-project";

import { portNarrator } from "../narrator/port.ts";
import { frames } from "./frames.ts";
import { lottieParts } from "./lottie-parts.ts";
import {
  type DrawingMessage,
  type FilesAnswer,
  type FilesQuestion,
  type FromBuild,
  shown,
  type SoundMessage,
  type ToBuild,
} from "./protocol.ts";

/** What the build worker's entry file gives. */
export interface BuildHostEnv {
  /** Posts a message to the page. */
  post(message: FromBuild, transfer: Transferable[]): void;
  /** Lazy browser `Bundler` (`esbuild-wasm`), only invoked when bundling a `.zip` file. */
  bundler(): Promise<Bundler>;
  /** Loads the bundles as modules. */
  modules: ModulesLike;
  /** The URLs of the packages that the page provides (`@beff/aula`, `@beff/aula-method`). */
  player: ImportMap;
  /** The stems of the music beds: from the server (`aula web`) or the site's folder (`aula site`). */
  music: MusicLike;
}

/** The build over the page's workspace: give it each message of the page. */
export function buildHost(env: BuildHostEnv): (message: ToBuild) => void {
  let asked = 0;
  let trees = 0;
  let narratorAsked = false;
  const answers = new Map<number, (answer: FilesAnswer) => void>();
  const filesOf = (tree: number) => {
    const ask = (question: FilesQuestion): Promise<FilesAnswer> => {
      const id = asked++;
      const { promise, resolve } = Promise.withResolvers<FilesAnswer>();
      answers.set(id, resolve);
      env.post({ kind: "files", id, tree, question }, []);
      return promise;
    };
    return {
      bundle: async (): Promise<Either<Diagnostic[], WorkspaceBundle> | null> => {
        const answer = await ask({ kind: "bundle" });
        if (answer.kind !== "bundle") throw new Error(`the page answered ${answer.kind} to a question of the bundle`);
        return answer.result;
      },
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
      bytes: async (path: string): Promise<Uint8Array | null> => {
        const answer = await ask({ kind: "bytes", path });
        if (answer.kind !== "bytes")
          throw new Error(`the page answered ${answer.kind} to a read of the bytes of ${path}`);
        return answer.bytes;
      },
      list: async (folder: string): Promise<string[]> => {
        const answer = await ask({ kind: "list", folder });
        if (answer.kind !== "list") throw new Error(`the page answered ${answer.kind} to a list of ${folder}`);
        return answer.names;
      },
    };
  };
  const projects = async (): Promise<Either<Diagnostic[], LocalProject[]>> => {
    const files = filesOf(trees++);
    // The clips of the `embed` rows and the pictures of `m.Image`: the engine reads their headers
    // at once, so the build reads the files first. Each load reads them again.
    const clips = new Map<string, Uint8Array | null>();
    const wanted = new Set<string>();
    const media = (path: string): MediaSource | undefined => {
      const found = clips.get(path);
      if (found === undefined) wanted.add(path);
      return found ? { size: found.length, read: () => found } : undefined;
    };
    // Fetch any prebuilt bundle in parallel with loading the engine WASM. Loading the engine
    // before returning a Left guarantees `renderDiagnostic` in `shown` always has the engine ready.
    const [prebuilt] = await Promise.all([
      files.bundle(),
      loadEngine().then(async () => {
        await initG2p();
        env.post({ kind: "stage", stage: "engine" }, []);
      }),
    ]);
    let loaded: Either<Diagnostic[], LocalProject[]>;
    let includeDrafts = false;
    if (prebuilt !== null) {
      if (prebuilt._tag === "Left") {
        env.post({ kind: "stage", stage: "project" }, []);
        return prebuilt;
      }
      includeDrafts = prebuilt.right.includeDrafts === true;
      loaded = await loadBuiltProjects(prebuilt.right, workspaceHost(frames, media), env.modules, env.player);
    } else {
      const name = await files.name();
      if (name === null) {
        env.post({ kind: "stage", stage: "project" }, []);
        return { _tag: "Right", right: [] };
      }
      const workspace = { name: () => Promise.resolve(name), read: files.read, list: files.list };
      const bundler = await env.bundler();
      loaded = await loadProjects(workspace, workspaceHost(frames, media), env.modules, bundler, env.player);
    }
    env.post({ kind: "stage", stage: "project" }, []);
    if (loaded._tag === "Left") return loaded;
    loaded = { _tag: "Right", right: listedProjects(loaded.right, { includeDrafts }) };
    if (!narratorAsked) {
      narratorAsked = true;
      env.post({ kind: "narrator" }, []);
    }
    // A project reads its clips when it is built, not when the workspace is listed. The script
    // comes first, so the first request to the narrator goes at once: `readScript` runs it, reads
    // the clips that the `embed` rows asked for, and runs it again only while a clip is missing.
    // A chapter reads its pictures (`m.Image`: a move makes them) just before it is drawn
    // (`readChapter` runs its moves with no clock). A path that was read is not asked for again.
    // MathJax is loaded once before that sync chapter code (`loadTex`), as esbuild-wasm is loaded
    // only when opening a `.zip`: a cold visit never downloads it (#626).
    const read = async <T>(run: () => T): Promise<T> => {
      for (;;) {
        wanted.clear();
        const result = run();
        const missing = [...wanted].filter((path) => !clips.has(path));
        if (missing.length === 0) return result;
        await Promise.all(missing.map(async (path) => clips.set(path, await files.bytes(path))));
      }
    };
    const right = loaded.right.map((project) => {
      const walked = new Set<number>();
      return {
        ...project,
        readScript: async () => {
          await loadTex();
          return read(() => project.script());
        },
        readChapter: async (index: number): Promise<void> => {
          if (walked.has(index)) return;
          await loadTex();
          await read(() => project.walk?.(index));
          walked.add(index);
        },
      };
    });
    return { _tag: "Right", right };
  };
  // The port to the narrator worker: the page gives it after the first project load finishes.
  const narrator = Promise.withResolvers<MessagePort>();
  const built = localVideos(
    Capabilities.create<MusicCapability | VoiceCapability | WorkspaceCapability>({
      music: env.music,
      voice: portNarrator(narrator.promise),
      workspace: { projects },
    }),
  );

  /** The chapters that the page has of the current watch. */
  let sent: (BuiltChapter | undefined)[] = [];
  const post = (watch: number, { chapters, ...state }: BuildState): void => {
    const drawings: [number, DrawingMessage | undefined][] = [];
    const sounds: SoundMessage[] = [];
    const transfer: Transferable[] = [];
    chapters.forEach((chapter, index) => {
      const old = sent[index];
      if (chapter === old) return;
      if (!chapter) {
        drawings.push([index, undefined]);
        return;
      }
      /** The sound that the page has of each cue. */
      let had = old?.cues.map((cue) => cue.samples) ?? [];
      // A new drawing: the build parses each Lottie that it draws, so a chapter with only a new
      // sound has the same animation.
      if (chapter.animation !== old?.animation) {
        const { animation, cues, ...rest } = chapter;
        const keeps = cues.map((cue) => {
          const kept = cue.samples ? had.indexOf(cue.samples) : -1;
          return kept === -1 ? null : kept;
        });
        const places = cues.map(({ at, length, music }, i) => ({
          at,
          length,
          keep: keeps[i] ?? null,
          ...(music ? { music } : {}),
        }));
        drawings.push([index, { ...rest, lottie: lottieParts(animation), cues: places }]);
        had = keeps.map((kept) => (kept === null ? undefined : had[kept]));
      }
      chapter.cues.forEach((cue, i) => {
        if (!cue.samples || cue.samples === had[i]) return;
        const samples = cue.samples.slice();
        transfer.push(samples.buffer);
        sounds.push({ chapter: index, cue: i, samples });
      });
    });
    sent = chapters;
    // `state` is already without `chapters` (destructured above). Omit `warnings` too: the page
    // does not show them; `aula check` and `aula preview` print them.
    const texts = {
      building: state.building,
      timeline: state.timeline,
      duration: state.duration,
      errors: shown(state.errors),
    };
    env.post({ kind: "state", watch, state: texts, count: chapters.length, drawings, sounds }, transfer);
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
        });
        return;
      case "seek":
        built.build.seek(message.name, message.place);
        return;
      case "halt":
        built.halt();
        return;
      case "refresh":
        built.refresh(message.place);
        return;
      case "files": {
        const answer = answers.get(message.id);
        answers.delete(message.id);
        answer?.(message.answer);
        return;
      }
      case "narrator":
        narrator.resolve(message.port);
        return;
    }
  };
}
