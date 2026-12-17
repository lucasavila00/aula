// The build in its worker of the pool (build-task.ts starts it): the video build of
// aula-video (`localVideos`) over the page's workspace and the narrator, with its state
// posted to the page.
//
// `aula site` and `aula web` supply a prebuilt `WorkspaceBundle`: the build worker loads the
// engine and runs the bundle. The browser never bundles code.
//
// The page gets a state after each change of the build, with only what changed: the animation of
// a chapter goes to the page one time, and each audio of a chapter (the engine's mix) one time.
// The samples of an audio and the bytes of a scene are copied and transferred, so the page does not
// copy them on its thread.
//
// The article asks for the stills of its paragraphs (#1265), one chapter at a time: the build draws
// that chapter of the videos of its last load on the estimated clock of its script (the clock of
// the script before the narrator speaks), and gives the scene and the frame of each paragraph's
// still. The render task paints them (render-task.ts). So the page has one engine.

import { Capabilities } from "@beff/diy";
import { type LazyVideo, videoRun } from "@beff/aula";
import {
  type Either,
  type EngineClient,
  fault,
  Lazy,
  type MediaSource,
  type Diagnostic,
  estimateNarration,
  paragraphTexts,
  type EngineCapability,
  type G2pCapability,
  type NarrationLanguage,
  type TaggerCapability,
  type TexCapability,
  type TexSource,
} from "aula-engine";
import {
  entryVideos,
  listedProjects,
  type ListedWorkspace,
  loadBuiltVideos,
  loadProject,
  type LoadFile,
  type LocalVideo,
  localVideos,
  type NowCapability,
  thumbnailModule,
  thumbnailScene,
  type WorkspaceCapability,
  workspaceHost,
} from "aula-project";
import { type BuildState, type BuiltChapter, type MusicCapability, type Pauses, type VoiceCapability } from "aula-site";
import { effectiveVoice, type VoiceChoice } from "aula-voice";
import { paragraphStillFrames, paragraphWindow, plainFrames } from "aula-video";

import type { BuiltWorkspace } from "../capabilities.ts";
import { type NarratorWorkers, portNarrator } from "../narrator/port.ts";
import {
  type ChapterMessage,
  type ChapterStills,
  type Thumbnailed,
  type FilesAnswer,
  type FilesQuestion,
  type FromBuild,
  shown,
  type ToBuild,
} from "./protocol.ts";
import type { SlideChapterBytes } from "../render/protocol.ts";
import type { HostedUrl } from "./stems.ts";

/** A chapter's slides as the build worker draws them (#1262), in this worker only: its scene
 * and its paragraphs' text scenes go straight to the render worker (`sendSlides`, #1324); the
 * page gets only the metadata (`ChapterSlidesMeta` of protocol.ts). */
interface DrawnSlides {
  scene: Uint8Array<ArrayBuffer>;
  cardFrame: number;
  frames: number[];
  windows: [number, number][];
  alts: string[];
  embeds: boolean[];
  texts: (Uint8Array<ArrayBuffer> | null | undefined)[];
}

/** What the build task (build-task.ts) gives. */
export interface BuildHostEnv {
  /** Posts a message to the page. */
  post(message: FromBuild, transfer: Transferable[]): void;
  /** Sends a chapter's slides straight to the render worker (#1324), over the port between
   * the two workers, with the scene and text buffers transferred. */
  sendSlides(message: SlideChapterBytes, transfer: Transferable[]): void;
  /** Imports the files of the bundle, by their paths from the site root. */
  load: LoadFile;
  /** The stems of the music beds, given the URL of a hosted file (the page answers it from the
   * site bundle). */
  musicStems: (hostedUrl: HostedUrl) => Capabilities<MusicCapability>["musicStems"];
  /** The port to the page's narrator (narrator/port.ts). */
  narrator: MessagePort;
  /** The player's setting of the voice. */
  voices: VoiceChoice;
  /** The workers of the page that speak the cues of each family of voices. */
  workers: NarratorWorkers;
  /** The time now, in milliseconds (`performance.now`): the build measures its requests with it. */
  now: () => number;
  /** The engine of this worker (`getEngine` of `EngineCapability`). */
  getEngine: () => Promise<EngineClient>;
  /** The engine with its G2P data (`getG2p` of `G2pCapability`). */
  getG2p: () => Promise<EngineClient>;
  /** The engine with the tagger of a language (`getTagger` of `TaggerCapability`). */
  getTagger: (language: NarrationLanguage) => Promise<EngineClient>;
  /** MathJax of this worker (`tex` of `TexCapability`). */
  tex: TexSource;
}

/** The files that the engine reads of `files` (the clips of the `embed` items, the pictures of
 * `m.Image`, the font files): it reads their headers at once, so the build reads the files first.
 * `read` runs `run`, reads the files that it asked for, and runs it again only while a file is
 * missing. A path that was read is not asked for again. */
function reader(files: { bytes(path: string): Promise<Uint8Array | null | undefined> }): {
  media: (path: string) => MediaSource | undefined | null;
  read: <T>(run: () => T) => Promise<T>;
} {
  const clips = new Map<string, Uint8Array | null | undefined>();
  const wanted = new Set<string>();
  return {
    media: (path) => {
      const found = clips.get(path);
      if (found == null) wanted.add(path);
      return found ? { size: found.length, read: () => found } : undefined;
    },
    read: async (run) => {
      for (;;) {
        wanted.clear();
        const result = run();
        const missing = [...wanted].filter((path) => !clips.has(path));
        if (missing.length === 0) return result;
        await Promise.all(missing.map(async (path) => clips.set(path, await files.bytes(path))));
      }
    },
  };
}

/** The build over the page's workspace: give it each message of the page. */
export function buildHost(env: BuildHostEnv): (message: ToBuild) => void {
  /** The engine and MathJax: what a read of the words of a chapter waits for. The G2P data and
   * the taggers load on the first text of their language. MathJax loads after the engine: it does
   * not take the bandwidth of the engine's wasm (#626). */
  const words = async (): Promise<EngineClient> => {
    const engine = await env.getEngine();
    if ("async" in env.tex) await env.tex.async();
    return engine;
  };
  // The engine, then MathJax, load at once: a thumbnail waits for them, and for nothing else.
  void words();
  /** The engine and MathJax as capabilities: the code of the videos runs in a `videoRun` of them. */
  const engineCapabilities = Capabilities.create<EngineCapability | G2pCapability | TexCapability>({
    getEngine: env.getEngine,
    getG2p: env.getG2p,
    tex: env.tex,
  });
  /** The player's setting of the voice now: a `voices` message changes it, and the build loads
   * again, so each video is resolved for the voice that speaks it (#1461). */
  let voices = env.voices;
  let asked = 0;
  let trees = 0;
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
      bundle: async (): Promise<Either<Diagnostic[], BuiltWorkspace> | null | undefined> => {
        const answer = await ask({ kind: "bundle" });
        if (answer.kind !== "bundle") throw new Error(`the page answered ${answer.kind} to a question of the bundle`);
        return answer.result;
      },
      bytes: async (path: string): Promise<Uint8Array | null | undefined> => {
        const answer = await ask({ kind: "bytes", path });
        if (answer.kind !== "bytes")
          throw new Error(`the page answered ${answer.kind} to a read of the bytes of ${path}`);
        return answer.bytes;
      },
      hostedUrl: async (file: { name: string; sha256: string }): Promise<string> => {
        const answer = await ask({ kind: "hosted", name: file.name, sha256: file.sha256 });
        if (answer.kind !== "hosted")
          throw new Error(`the page answered ${answer.kind} to a question of the URL of ${file.name}`);
        return answer.url;
      },
    };
  };
  /** The videos of the last load: the stills read them. */
  let last: Promise<Either<Diagnostic[], ListedWorkspace>> | null | undefined = null;
  const projects = (): Promise<Either<Diagnostic[], ListedWorkspace>> => {
    last = load();
    return last;
  };
  /** The lazies of the last load (ADR 17): a new load makes new ones, then closes these. The
   * worker has no stop: the page ends it with its last load. */
  let scope: ReturnType<typeof Lazy.scope> | null | undefined = null;
  const load = async (): Promise<Either<Diagnostic[], ListedWorkspace>> => {
    const lazies = Lazy.scope();
    const before = scope;
    scope = lazies;
    await before?.[Symbol.asyncDispose]();
    const files = filesOf(trees++);
    const { media, read } = reader(files);
    // Fetch any prebuilt bundle in parallel with loading the engine WASM. Loading the engine
    // before returning a Left guarantees `renderDiagnostic` in `shown` always has the engine ready.
    const [prebuilt, engine] = await Promise.all([
      files.bundle(),
      env.getEngine().then((made) => {
        env.post({ kind: "stage", stage: "engine" }, []);
        return made;
      }),
    ]);
    // No files: no videos.
    if (prebuilt == null) {
      env.post({ kind: "stage", stage: "project" }, []);
      return {
        _tag: "Right",
        right: { ids: [], project: () => null },
      };
    }
    if (prebuilt._tag === "Left") {
      env.post({ kind: "stage", stage: "project" }, []);
      return prebuilt;
    }
    const includeDrafts = prebuilt.right.includeDrafts === true;
    const loaded = await loadBuiltVideos(
      engineCapabilities,
      prebuilt.right,
      workspaceHost(plainFrames(engine), media),
      env.load,
      (recommended, language) => effectiveVoice(recommended, voices, language),
    );
    env.post({ kind: "stage", stage: "project" }, []);
    if (loaded._tag === "Left") return loaded;
    const listed = listedProjects(loaded.right.videos, { includeDrafts });
    const host = workspaceHost(plainFrames(engine), media);
    // A video loads its chapters when it is built, one time (a keyed lazy of the scope of this load,
    // ADR 17), and it reads its clips then. The script comes first, so the first request to the
    // narrator goes at once: `readScript` runs it, reads the clips that the `embed` items asked for,
    // and runs it again only while a clip is missing. A chapter reads its pictures (`m.Image`: a
    // move makes them) just before it is drawn (`readChapter` runs its moves with no clock). A path
    // that was read is not asked for again.
    const opened = lazies.keyed((id: string) =>
      withReads(listed.find((one) => one.id === id) ?? fault(`no listed video ${id}`)),
    );
    const project = (id: string): Promise<Either<Diagnostic[], LocalVideo>> | null | undefined =>
      listed.some((one) => one.id === id) ? opened(id) : null;
    const withReads = async (video: LazyVideo): Promise<Either<Diagnostic[], LocalVideo>> => {
      const loadedProject = await loadProject(engine, video, host);
      if (loadedProject._tag === "Left") return loadedProject;
      const one = loadedProject.right;
      const walked = new Set<number>();
      return {
        _tag: "Right",
        right: {
          ...one,
          readScript: async (pauses?: Pauses | null | undefined) => {
            await words();
            await using run = await videoRun(engineCapabilities);
            return await read(() => one.script(pauses));
          },
          readChapter: async (index: number): Promise<void> => {
            if (walked.has(index)) return;
            await words();
            await using run = await videoRun(engineCapabilities);
            await read(() => one.walk?.(index));
            walked.add(index);
          },
        },
      };
    };
    return { _tag: "Right", right: { ids: listed.map((one) => one.id), project } };
  };
  /** The loaded video `name` of the last load (or a load, before the first), or null when it does
   * not load. */
  const loadedProject = async (
    name: string,
    what: string,
  ): Promise<{ engine: EngineClient; project: LocalVideo } | null | undefined> => {
    const loaded = await (last ?? projects());
    const engine = await words();
    if (loaded._tag === "Left") return null;
    const found = loaded.right.project(name);
    if (found == null) throw new Error(`the ${what} of the video ${name}, which the workspace does not have`);
    const project = await found;
    return project._tag === "Left" ? null : { engine, project: project.right };
  };
  /** The stills of chapter `chapter` of the video `name` (#1265), from the videos of the last load
   * (or a load, before the first). */
  const stills = async (name: string, chapter: number): Promise<ChapterStills | null | undefined> => {
    const found = await loadedProject(name, "stills");
    if (found == null) return null;
    const { engine, project } = found;
    await using run = await videoRun(engineCapabilities);
    const texts = project.texts();
    if (texts._tag === "Left") return null;
    const text = texts.right[chapter];
    if (text == null || text.paragraphs.length === 0) return null;
    const script = await (project.readScript?.() ?? project.script());
    if (script._tag === "Left") return null;
    await project.readChapter?.(chapter + 1);
    const drawn = project.render(
      chapter + 1,
      estimateNarration(engine, script.right.script[chapter + 1] ?? [], project.language),
    );
    if (drawn._tag === "Left") return null;
    const { scene, timeline } = drawn.right;
    const { narration, frames } = timeline;
    const moves = [...timeline.moves];
    // A paragraph past the narrated ones (no `say` item) shows the still of the last narrated one.
    const byCue = paragraphStillFrames(engine, narration, text, frames, moves).map((still) => still.frame);
    return {
      scene,
      frames: text.paragraphs.map((_, at) => byCue[Math.min(at, byCue.length - 1)] ?? 0),
      alts: text.paragraphs.map((paragraph) => paragraph.moves.map((move) => move.note).join(" ")),
    };
  };
  /** The thumbnail of the video `name` (ADR 16): the video of the entry file of the bundle, its
   * thunk called, drawn with the theme and the language of the video: the scene of one frame, or
   * the message of its first error. It waits for the engine and MathJax only: it loads no chapter.
   * It reads the files that it asks for (the font files of the theme, the pictures of `m.Image`). */
  const thumbnail = async (name: string): Promise<Thumbnailed> => {
    const engine = await words();
    const files = filesOf(trees++);
    const prebuilt = await files.bundle();
    const failed = (problems: readonly Diagnostic[]): Thumbnailed => ({
      scene: null,
      problem: problems[0]?.message ?? `the thumbnail of the video ${name} has an error`,
    });
    if (prebuilt == null) return failed([]);
    if (prebuilt._tag === "Left") return failed(prebuilt.left);
    const { media, read } = reader(files);
    const host = workspaceHost(plainFrames(engine), media);
    const entry = await entryVideos(engineCapabilities, prebuilt.right, host, env.load, (recommended, language) =>
      effectiveVoice(recommended, voices, language),
    );
    if (entry._tag === "Left") return failed(entry.left);
    const video = entry.right.videos.find((one) => one.id === name);
    if (video == null) return failed([]);
    const module = await thumbnailModule(engine, video, host);
    if (module._tag === "Left") return failed(module.left);
    await using run = await videoRun(engineCapabilities);
    const drawn = await read(() => thumbnailScene(video, module.right, host));
    return drawn._tag === "Left" ? failed(drawn.left) : { scene: drawn.right, problem: null };
  };
  /** The slides of timeline chapter `chapter` of the video `name` (#1262), from the videos of
   * the last load: like the stills, and for each paragraph its window, whether it has an
   * `embed`, and its text scene (the engine shapes its words, centred for the band). The title card
   * (chapter 0) has only its card frame, at 60 % of its frames, as its still. */
  const slides = async (name: string, chapter: number): Promise<DrawnSlides | null | undefined> => {
    const found = await loadedProject(name, "slides");
    if (found == null) return null;
    const { engine, project } = found;
    await using run = await videoRun(engineCapabilities);
    const script = await (project.readScript?.() ?? project.script());
    if (script._tag === "Left") return null;
    await project.readChapter?.(chapter);
    const drawn = project.render(
      chapter,
      estimateNarration(engine, script.right.script[chapter] ?? [], project.language),
    );
    if (drawn._tag === "Left") return null;
    const { scene, timeline } = drawn.right;
    const { narration, frames } = timeline;
    const moves = [...timeline.moves];
    const cardFrame = (end: number): number => Math.min(Math.max(Math.floor(0.6 * end), 0), Math.max(frames - 1, 0));
    if (chapter === 0) {
      return { scene, cardFrame: cardFrame(frames), frames: [], windows: [], alts: [], embeds: [], texts: [] };
    }
    const texts = project.texts();
    if (texts._tag === "Left") return null;
    const text = texts.right[chapter - 1];
    if (text == null) return null;
    const byCue = paragraphStillFrames(engine, narration, text, frames, moves).map((still) => still.frame);
    const headingEnd = narration.cues[0]?.endFrame ?? 0;
    return {
      scene,
      cardFrame: cardFrame(headingEnd),
      frames: text.paragraphs.map((_, at) => byCue[Math.min(at, byCue.length - 1)] ?? 0),
      windows: text.paragraphs.map((_, at) => paragraphWindow(engine, narration, text, at + 1, frames, moves)),
      alts: text.paragraphs.map((paragraph) => paragraph.moves.map((move) => move.note).join(" ")),
      embeds: text.paragraphs.map((paragraph) => paragraph.embeds.length > 0),
      texts: paragraphTexts(engine, text).map((paragraph) => {
        const made = project.slideText?.(paragraph);
        return made == null ? null : new Uint8Array(made);
      }),
    };
  };
  const built = localVideos(
    Capabilities.create<
      | EngineCapability
      | MusicCapability
      | NowCapability
      | TaggerCapability
      | TexCapability
      | VoiceCapability
      | WorkspaceCapability
    >({
      getEngine: env.getEngine,
      getTagger: env.getTagger,
      tex: env.tex,
      // The URL of a stem, from the files of the last load: a change of the workspace (`aula web`)
      // can list other stems.
      musicStems: env.musicStems((file) => filesOf(trees - 1).hostedUrl(file)),
      now: env.now,
      voice: portNarrator(env.narrator, env.workers),
      getProjects: projects,
    }),
  );

  /** The chapters that the page has of the current watch. */
  let sent: (BuiltChapter | undefined | null)[] = [];
  /** The states that go to the page, in their order: each waits for the engine, which writes the
   * text of its errors. */
  let posting = Promise.resolve();
  const post = (watch: number, { chapters, ...state }: BuildState): void => {
    const changed: [number, ChapterMessage | undefined | null][] = [];
    const transfer: Transferable[] = [];
    chapters.forEach((chapter, index) => {
      const old = sent[index];
      if (chapter === old) return;
      if (!chapter) {
        changed.push([index, undefined]);
        return;
      }
      const { scene, sound, ...rest } = chapter;
      // A chapter with only a new audio has the same scene.
      let bytes: ChapterMessage["scene"] = null;
      if (!old || scene !== old.scene) {
        bytes = scene.slice();
        transfer.push(bytes.buffer);
      }
      let samples: ChapterMessage["sound"] = undefined;
      if (sound && old && sound === old.sound) samples = "kept";
      else if (sound) {
        samples = sound.slice();
        transfer.push(samples.buffer);
      }
      changed.push([index, { ...rest, scene: bytes, sound: samples }]);
    });
    sent = chapters;
    // `state` is already without `chapters` (destructured above). Omit `warnings` too: the page
    // does not show them; `aula check` and `aula preview` print them.
    const texts = (engine: EngineClient) => ({
      building: state.building,
      place: state.place,
      video: state.video,
      timeline: state.timeline,
      duration: state.duration,
      soundStarts: state.soundStarts,
      errors: shown(engine, state.errors),
      stems: state.stems,
      voice: state.voice,
      speed: state.speed,
      theme: state.theme,
      speeches: state.speeches,
      paragraphs: state.paragraphs,
    });
    posting = posting.then(env.getEngine).then((engine) => {
      env.post({ kind: "state", watch, state: texts(engine), count: chapters.length, chapters: changed }, transfer);
    });
  };

  return (message) => {
    switch (message.kind) {
      case "show":
        void env.getEngine().then((engine) => {
          env.post({ kind: "shown", id: message.id, diagnostics: shown(engine, message.diagnostics) }, []);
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
      case "playing":
        built.build.playing(message.playing);
        return;
      case "refresh":
        built.refresh(message.place);
        return;
      case "voices":
        voices = message.voices;
        built.refresh(message.place);
        return;
      case "rate":
        built.rate(message.rate);
        return;
      case "speed":
        built.speed(message.speed);
        return;
      case "tune":
        built.tune(message.tuning, message.place);
        return;
      case "stills":
        void stills(message.name, message.chapter).then((found) => {
          env.post({ kind: "stilled", id: message.id, stills: found }, found == null ? [] : [found.scene.buffer]);
        });
        return;
      case "thumbnail":
        void thumbnail(message.name).then((found) => {
          env.post({ kind: "thumbnailed", id: message.id, ...found }, found.scene == null ? [] : [found.scene.buffer]);
        });
        return;
      case "slides":
        void slides(message.name, message.chapter).then((found) => {
          if (found == null) {
            env.post({ kind: "slided", id: message.id, slides: null }, []);
            return;
          }
          // The bytes go straight to the render worker first (#1324), under the page's key;
          // the page then gets only what it shows. Each paragraph's text scene is named from
          // the chapter key and its place, the same name in both messages.
          const textKey = (paragraph: number): string => `${message.key}#${String(paragraph)}`;
          const texts = found.texts.flatMap((text, paragraph) =>
            text == null ? [] : [{ textKey: textKey(paragraph), text }],
          );
          env.sendSlides({ kind: "chapter", key: message.key, scene: found.scene, texts }, [
            found.scene.buffer,
            ...texts.map((text) => text.text.buffer),
          ]);
          env.post(
            {
              kind: "slided",
              id: message.id,
              slides: {
                key: message.key,
                cardFrame: found.cardFrame,
                frames: found.frames,
                windows: found.windows,
                alts: found.alts,
                embeds: found.embeds,
                textKeys: found.texts.map((text, paragraph) => (text == null ? null : textKey(paragraph))),
              },
            },
            [],
          );
        });
        return;
      case "files": {
        const answer = answers.get(message.id);
        answers.delete(message.id);
        answer?.(message.answer);
        return;
      }
    }
  };
}
