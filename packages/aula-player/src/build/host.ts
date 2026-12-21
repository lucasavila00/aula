// The build in its worker of the pool (build-task.ts starts it): the video build of
// aula-video (`localVideos`) over the page's workspace and the narrator, with its state
// posted to the page.
//
// `aula build` and `aula dev` supply a prebuilt bundle for each video: the build worker loads the
// engine and runs the bundle of the video. The browser never bundles code.
//
// The page gets a state after each change of the build, with only what changed: the animation of
// a chapter goes to the page one time, and each audio of a chapter (the engine's mix) one time.
// The samples of an audio and the bytes of a scene are copied and transferred, so the page does not
// copy them on its thread.
//
// The article asks for the stills of its paragraphs, one chapter at a time: the build draws
// that chapter of the videos of its last load on the estimated clock of its script (the clock of
// the script before the narrator speaks), and gives the scene and the frame of each paragraph's
// still. The render task paints them (render-task.ts). So the page has one engine.

import type { Capabilities } from "@beff/diy";
import {
  type Diagnostic,
  estimateNarration,
  type TexCapability,
  type AssetsCapability,
  getEngineMemoized,
  type RunStorageCapability,
} from "aula-engine";
import {
  type BuildState,
  type BuiltChapter,
  entryVideos,
  fileReader,
  type LocalVideo,
  localVideos,
  type ModulesCapability,
  openBundle,
  type StageCapability,
  thumbnailModule,
  thumbnailScene,
  type VoiceCapability,
  wordsReady,
  type WorkspaceCapability,
  workspaceHost,
} from "aula-project";
import { slideTextScene } from "../slide-text.ts";
import { effectiveVoice, type VoiceChoice } from "aula-voice";
import { plainFrames } from "aula-video";

import type { ClockCapability } from "aula-engine/capability";
import {
  type ChapterMessage,
  type ChapterStills,
  type Thumbnailed,
  type FromBuild,
  shown,
  type ToBuild,
} from "./protocol.ts";
import type { SlideChapterBytes } from "../render/protocol.ts";

/** A chapter's slides as the build worker draws them, in this worker only: its scene
 * and its paragraphs' text scenes go straight to the render worker (`sendSlides`); the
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

/** The bag of the build's worker (the entry of the pool worker makes it): the engine's files, the
 * clock, the values of the run, MathJax, the page's narrator, the page's files, the modules of the
 * bundle and the stages of a load. */
export type BuildWorkerIo =
  | AssetsCapability
  | ClockCapability
  | ModulesCapability
  | RunStorageCapability
  | StageCapability
  | TexCapability
  | VoiceCapability
  | WorkspaceCapability;
export type BuildWorkerCapabilities = Capabilities<BuildWorkerIo>;

/** The build over the page's workspace, with the player's setting of the voice `voices` at the
 * start: `post` posts a message to the page, and `sendSlides` sends a chapter's slides straight to
 * the render worker, with the scene and text buffers transferred. Give it each message of
 * the page but the answers of its files (build-task.ts gives those to `workspace`). */
export function buildHost(
  capabilities: BuildWorkerCapabilities,
  post: (message: FromBuild, transfer: Transferable[]) => void,
  sendSlides: (message: SlideChapterBytes, transfer: Transferable[]) => void,
  voices: VoiceChoice,
): (message: Exclude<ToBuild, { kind: "files" }>) => void {
  // The engine, then MathJax, load at once: a thumbnail waits for them, and for nothing else.
  void wordsReady(capabilities);
  /** The player's setting of the voice now, for the thumbnails: a `voices` message changes it. */
  let choice = voices;
  /** The loaded video `name` of the last load (or a load, before the first), or null when it does
   * not load. */
  const loadedProject = async (name: string, what: string): Promise<LocalVideo | null | undefined> => {
    const loaded = await built.projects();
    await wordsReady(capabilities);
    if (loaded._tag === "Left") return null;
    const found = loaded.right.project(name);
    if (found == null) throw new Error(`the ${what} of the video ${name}, which the workspace does not have`);
    const project = await found;
    return project._tag === "Left" ? null : project.right;
  };
  /** The stills of chapter `chapter` of the video `name`, from the videos of the last load (or a
   * load, before the first): the still and the alt text of each paragraph (`timeline.paragraphs`).
   * A chapter with no paragraph has none. */
  const stills = async (name: string, chapter: number): Promise<ChapterStills | null | undefined> => {
    const project = await loadedProject(name, "stills");
    if (project == null) return null;
    const script = await (project.readScript?.() ?? project.script());
    if (script._tag === "Left") return null;
    await project.readChapter?.(chapter + 1);
    const drawn = project.render(
      chapter + 1,
      estimateNarration(capabilities, script.right.script[chapter + 1] ?? [], project.language),
      effectiveVoice(project.narrator, choice),
    );
    if (drawn._tag === "Left") return null;
    const { scene, timeline } = drawn.right;
    const { paragraphs } = timeline;
    if (paragraphs.length === 0) return null;
    return { scene, frames: paragraphs.map((p) => p.still), alts: paragraphs.map((p) => p.alt) };
  };
  /** A loaded thumbnail: draws its one frame, and reads the files that it asks for (the font files
   * of the theme, the pictures of `m.Image`), when called. */
  type ThumbnailDraw = () => Promise<Thumbnailed>;
  /** Loads the video of the entry file of the bundle of `name` and its thumbnail module (ADR 16),
   * without drawing: the scene of one frame, or the message of its first error, once drawn. It
   * waits for the engine and MathJax only: it loads no chapter. */
  const prepareThumbnail = async (name: string): Promise<ThumbnailDraw> => {
    await wordsReady(capabilities);
    const files = capabilities.workspace.open();
    const site = await files.videos();
    const failed = (problems: readonly Diagnostic[]): Thumbnailed => ({
      scene: null,
      problem: problems[0]?.message ?? `the thumbnail of the video ${name} has an error`,
    });
    const error =
      (problems: readonly Diagnostic[]): ThumbnailDraw =>
      () =>
        Promise.resolve(failed(problems));
    if (site == null) return error([]);
    if (site._tag === "Left") return error(site.left);
    const bundle = await openBundle(capabilities, files, site.right, name);
    if (bundle._tag === "Left") return error(bundle.left);
    const { media, read } = fileReader(bundle.right);
    const host = workspaceHost(await plainFrames(capabilities), media);
    const entry = await entryVideos(capabilities, bundle.right, host, capabilities.modules);
    if (entry._tag === "Left") return error(entry.left);
    const video = entry.right.videos.find((one) => one.id === name);
    if (video == null) return error([]);
    const module = await thumbnailModule(capabilities, video, host);
    if (module._tag === "Left") return error(module.left);
    return async () => {
      const drawn = await read(() => thumbnailScene(video, module.right, host));
      return drawn._tag === "Left" ? failed(drawn.left) : { scene: drawn.right, problem: null };
    };
  };
  /** The thumbnail requests of a wave: its id and its loaded thumbnail. The build loads all the
   * modules of a wave before it draws any of them, so the modules are asked for together and the
   * thumbnails of a screen show together; a request that comes while the wave draws is the next
   * wave. */
  let wave: { id: number; ready: Promise<ThumbnailDraw> }[] = [];
  let draining = false;
  const drainThumbnails = async (): Promise<void> => {
    while (wave.length > 0) {
      const asked = [...wave];
      draining = true;
      const draws = await Promise.all(asked.map((one) => one.ready));
      // Requests that arrived while the modules loaded belong to this wave too.
      if (wave.length !== asked.length) continue;
      wave = [];
      draining = false;
      // The build draws them one after the other on its one engine.
      for (const [at, one] of asked.entries()) {
        const draw = draws[at];
        if (draw == null) throw new Error(`the thumbnail of the request ${String(one.id)} has no draw`);
        void draw().then((found) => {
          post({ kind: "thumbnailed", id: one.id, ...found }, found.scene == null ? [] : [found.scene.buffer]);
        });
      }
      if (wave.length > 0 && !draining) void drainThumbnails();
    }
  };
  const askThumbnail = (id: number, name: string): void => {
    wave.push({ id, ready: prepareThumbnail(name) });
    if (!draining) void drainThumbnails();
  };
  /** The slides of timeline chapter `chapter` of the video `name`, from the videos of the last
   * load: its card frame, and for each paragraph (`timeline.paragraphs`) its still, its window,
   * its alt text, whether it has an `embed`, and its text scene (the engine shapes its words,
   * centred for the band). The title card (chapter 0) has only its card frame. */
  const slides = async (name: string, chapter: number): Promise<DrawnSlides | null | undefined> => {
    const engine = await getEngineMemoized(capabilities);
    const project = await loadedProject(name, "slides");
    if (project == null) return null;
    const script = await (project.readScript?.() ?? project.script());
    if (script._tag === "Left") return null;
    await project.readChapter?.(chapter);
    const drawn = project.render(
      chapter,
      estimateNarration(capabilities, script.right.script[chapter] ?? [], project.language),
      effectiveVoice(project.narrator, choice),
    );
    if (drawn._tag === "Left") return null;
    const { scene, timeline } = drawn.right;
    const { paragraphs } = timeline;
    const views = {
      scene,
      cardFrame: timeline.cardFrame,
      frames: paragraphs.map((p) => p.still),
      windows: paragraphs.map((p) => p.window),
      alts: paragraphs.map((p) => p.alt),
      embeds: paragraphs.map((p) => p.hasEmbed),
    };
    if (chapter === 0) return { ...views, texts: [] };
    const texts = project.texts();
    if (texts._tag === "Left") return null;
    const text = texts.right[chapter - 1];
    if (text == null) return null;
    return {
      ...views,
      texts: engine.engine.paragraphTexts(text).map((paragraph) => {
        const laid = project.slideText?.(paragraph);
        return laid == null
          ? null
          : new Uint8Array(project.withFonts(() => slideTextScene(laid.lines, project.theme, laid.fontSize)));
      }),
    };
  };
  const built = localVideos(capabilities, voices);

  /** The chapters that the page has of the current watch. */
  let sent: (BuiltChapter | undefined | null)[] = [];
  /** The states that go to the page, in their order: each waits for the engine, which writes the
   * text of its errors. */
  let posting = Promise.resolve();
  const postState = (watch: number, { chapters, ...state }: BuildState): void => {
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
    const texts = () => ({
      building: state.building,
      place: state.place,
      video: state.video,
      timeline: state.timeline,
      duration: state.duration,
      soundStarts: state.soundStarts,
      errors: shown(capabilities, state.errors),
      stems: state.stems,
      voice: state.voice,
      speed: state.speed,
      theme: state.theme,
      speeches: state.speeches,
      paragraphs: state.paragraphs,
      markdown: state.markdown,
    });
    posting = posting.then(() => {
      post({ kind: "state", watch, state: texts(), count: chapters.length, chapters: changed }, transfer);
    });
  };

  return (message) => {
    switch (message.kind) {
      case "show":
        post({ kind: "shown", id: message.id, diagnostics: shown(capabilities, message.diagnostics) }, []);
        return;
      case "watch":
        sent = [];
        built.build.watch(message.name, {
          changed: (state) => {
            postState(message.watch, state);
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
        choice = message.voices;
        built.voices(message.voices, message.place);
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
          post({ kind: "stilled", id: message.id, stills: found }, found == null ? [] : [found.scene.buffer]);
        });
        return;
      case "thumbnail":
        askThumbnail(message.id, message.name);
        return;
      case "slides":
        void slides(message.name, message.chapter).then((found) => {
          if (found == null) {
            post({ kind: "slided", id: message.id, slides: null }, []);
            return;
          }
          // The bytes go straight to the render worker first (#1324), under the page's key;
          // the page then gets only what it shows. Each paragraph's text scene is named from
          // the chapter key and its place, the same name in both messages.
          const textKey = (paragraph: number): string => `${message.key}#${String(paragraph)}`;
          const texts = found.texts.flatMap((text, paragraph) =>
            text == null ? [] : [{ textKey: textKey(paragraph), text }],
          );
          sendSlides({ kind: "chapter", key: message.key, scene: found.scene, texts }, [
            found.scene.buffer,
            ...texts.map((text) => text.text.buffer),
          ]);
          post(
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
    }
  };
}
