// The messages between the page and the build (build-task.ts), on the port that the build task
// gets. The build bundles
// the projects, runs the engine, asks the narrator for the clock and the speech of each cue, and
// keeps them. The page has
// the files of the site (the site list and the bundle of each video), the DOM, the render worker and
// Web Audio. Both sides are aula's code, in the same run: the messages are read as their types.

import type { Capabilities } from "@beff/diy";
import { type Either, type Diagnostic, getEngine, type RunStorageCapability } from "aula-engine";
import type { BuildState, BuiltChapter, Place, Tuning } from "aula-site";
import type { VoiceChoice } from "aula-voice";

import type { SiteBundles } from "aula-project";

/** A diagnostic with its text, as `renderDiagnostics` of `aula-engine` writes it. The text
 * needs the engine, which only the build worker loads: so the build worker writes it, and the
 * page shows it (`diagnosticText`). Every diagnostic the page shows comes from `shown` in the
 * same run, so it is read as this type. */
export type ShownDiagnostic = Diagnostic & { text: string };

/** `diagnostics` with their texts, in the build worker. */
export const shown = (
  capabilities: Capabilities<RunStorageCapability>,
  diagnostics: readonly Diagnostic[],
): ShownDiagnostic[] => {
  const { engine } = getEngine(capabilities);
  return diagnostics.map((diagnostic) => ({
    ...diagnostic,
    text: engine.renderDiagnostics([diagnostic]).trimEnd(),
  }));
};

/** The text of a diagnostic that the build worker gave (`shown`), in the page. */
export function diagnosticText(diagnostic: ShownDiagnostic): string {
  return diagnostic.text;
}

/** A question of the build worker about the site: its list, or the bytes of a file of the bundle
 * of a video (a path from the folder of the bundle). */
export type FilesQuestion = { kind: "videos" } | { kind: "file"; video: string; path: string };

/** The answer to a `FilesQuestion`, by its kind. The list is null when the page has no files. */
export type FilesAnswer =
  | { kind: "videos"; result: Either<Diagnostic[], SiteBundles> | null | undefined }
  | { kind: "file"; bytes: Uint8Array };

/** Page to build worker. */
export type ToBuild =
  /** The texts of the diagnostics of a site list that is a Left (`shown`): the engine writes
   * them, and it runs in the worker only. */
  | { kind: "show"; id: number; diagnostics: Diagnostic[] }
  /** Watch video `name`: the states of its build come back with `watch`, the number of this
   * watch. */
  | { kind: "watch"; watch: number; name: string }
  | { kind: "seek"; name: string; place: Place }
  /** The player plays now, or not (#1172): the build limits its requests to the narrator only
   * while it plays. */
  | { kind: "playing"; playing: boolean }
  /** The files changed, with the player at `place` of its timeline: the build starts its loop
   * there. */
  | { kind: "refresh"; place: Place }
  /** The player's setting of the voice changed, with the player at `place`: the build makes the
   * video again with the new effective voice, from there (#934). */
  | { kind: "voices"; voices: VoiceChoice; place: Place }
  /** The rate of the player's sound (its first play): the build mixes each chapter at it. */
  | { kind: "rate"; rate: number }
  /** The speed of the player (#1151): the build mixes each chapter at it. */
  | { kind: "speed"; speed: number }
  /** The player's pauses and mix changed, with the player at `place` (#1115): the build makes the
   * video again with them, from there. */
  | { kind: "tune"; tuning: Tuning; place: Place }
  | { kind: "files"; id: number; answer: FilesAnswer }
  /** The stills of chapter `chapter` (0: the first chapter after the title card) of video `name`,
   * for its article (#1265): they come back with `stilled` and this `id`. */
  | { kind: "stills"; id: number; name: string; chapter: number }
  /** The slides of timeline chapter `chapter` (0: the title card) of video `name`, for its
   * slides page (#1262): they come back with `slided` and this `id`. `key` names this chapter's
   * scene in the render worker (`slideChapterKey`): the build worker sends the scene and the text
   * scenes straight to the render worker under it (#1324), so the page carries no chapter bytes. */
  | { kind: "slides"; id: number; name: string; chapter: number; key: string }
  /** The thumbnail of video `name`, from the entry file of the bundle (ADR 16): it comes back
   * with `thumbnailed` and this `id`. */
  | { kind: "thumbnail"; id: number; name: string };

/** A drawn thumbnail: the scene of its one frame, or the message of its error. */
export interface Thumbnailed {
  scene: Uint8Array<ArrayBuffer> | null | undefined;
  problem: string | null | undefined;
}

/** What the article needs to paint the stills of a chapter: its scene, drawn on the estimated
 * clock of its script, and for each paragraph the frame of its still and its alt text (the notes
 * of its `show` items), from `paragraphs` of the engine's timeline. */
export interface ChapterStills {
  scene: Uint8Array<ArrayBuffer>;
  frames: number[];
  alts: string[];
}

/** The key of timeline chapter `chapter` of video `name` at files `revision` (#1324): the
 * name of its scene and of its text scenes in the render worker. One key is made in one place:
 * the page makes it (`slides.ts`), the build worker sends the chapter's bytes under it to the
 * render worker, and the page's small `show` messages name it (`render/protocol.ts`). */
export const slideChapterKey = (revision: number, name: string, chapter: number): string =>
  JSON.stringify([revision, name, chapter]);

/** What the slides page shows of a chapter, without its bytes: the key of its scene in the
 * render worker; the frame of its card (the title or chapter slide) and of each paragraph's
 * slide (`cardFrame` and `paragraphs` of the engine's timeline); the window of each paragraph; the alt
 * text of each paragraph (the notes of its `show` items); whether each paragraph has an `embed`;
 * and the key of the text scene of each paragraph in the render worker, or null when the host
 * gives none (its words, no shadow, shaped in the engine). The title card (chapter 0) has only
 * its card frame. The scene and the text scenes themselves go from the build worker straight to
 * the render worker and never cross the page's thread. */
export interface ChapterSlidesMeta {
  key: string;
  cardFrame: number;
  frames: number[];
  windows: [number, number][];
  alts: string[];
  embeds: boolean[];
  textKeys: (string | null | undefined)[];
}

/** The state of a build without its chapters (they come apart, only when they change) and without
 * its timing warnings (`aula check` and `aula preview` print those; the player does not show them).
 * Its `errors` are the worker's `shown` diagnostics, with their texts. */
type StateMessage = Omit<BuildState, "chapters" | "warnings" | "errors"> & { errors: ShownDiagnostic[] };

/** A new state of a chapter as it goes to the page: its scene when it is new, and its audio when it
 * is new. The page keeps the rest. */
export interface ChapterMessage extends Omit<BuiltChapter, "scene" | "sound"> {
  /** The bytes of a new scene (transferred); null: the page keeps the scene that it has. */
  scene: Uint8Array<ArrayBuffer> | null | undefined;
  /** The new audio of the chapter (transferred); "kept": the page keeps the audio that it has;
   * undefined: no audio yet. */
  sound: Float32Array<ArrayBuffer> | "kept" | undefined | null;
}

/** The steps of a project load that the worker tells the page. */
export type LoadStage = "engine" | "project";

/** Build worker to page. */
export type FromBuild =
  | { kind: "shown"; id: number; diagnostics: ShownDiagnostic[] }
  /** The new state of the build of watch `watch`: its `count` chapters, and each chapter that
   * changed by its index (undefined: not drawn). The build posts each animation one time and each
   * audio one time, and transfers the samples. */
  | {
      kind: "state";
      watch: number;
      state: StateMessage;
      count: number;
      chapters: [number, ChapterMessage | undefined | null][];
    }
  | { kind: "files"; id: number; tree: number; question: FilesQuestion }
  /** A step of the load of a project: the engine is ready, the project's code
   * ran. The page's splash shows them (src/splash/). */
  | { kind: "stage"; stage: LoadStage }
  /** The stills of the request `id` (transferred): null when the chapter has no paragraph, or its
   * script or its drawing has errors (the player shows them). */
  | { kind: "stilled"; id: number; stills: ChapterStills | null | undefined }
  /** The slides of the request `id`: only what the page shows (`ChapterSlidesMeta`); the
   * chapter's scene and text scenes went straight from the build worker to the render worker
   * (#1324). Null when the chapter has no text, or its script or its drawing has errors (the
   * player shows them). */
  | { kind: "slided"; id: number; slides: ChapterSlidesMeta | null | undefined }
  /** The thumbnail of the request `id` (its scene transferred). */
  | ({ kind: "thumbnailed"; id: number } & Thumbnailed);
