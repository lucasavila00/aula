// The messages between the page and the build worker (build-worker.ts). The build worker bundles
// the projects, runs the engine, asks the narrator for the clock and the speech of each cue, and
// keeps them. The page has
// the files of the workspace (a folder, a zip, the server's routes), the DOM, lottie-web and Web
// Audio. Both sides are aula's code, in the same run: the messages are read as their types.

import type { Either } from "@beff/aula-core/errors";
import { type Diagnostic, renderDiagnostic } from "@beff/aula-core/text";
import type { WorkspaceBundle } from "@beff/aula-bundle";
import type { BuildState, BuiltChapter, Place, Video } from "@beff/aula-project";

/** A diagnostic with its text, as `renderDiagnostic` of `@beff/aula-core/text` writes it. The text
 * needs the engine, which only the build worker loads: so the build worker writes it, and the
 * page shows it (`diagnosticText`). */
type ShownDiagnostic = Diagnostic & { text: string };

/** `diagnostics` with their texts, in the build worker. */
export const shown = (diagnostics: readonly Diagnostic[]): ShownDiagnostic[] =>
  diagnostics.map((diagnostic) => ({ ...diagnostic, text: renderDiagnostic(diagnostic) }));

/** The text of a diagnostic that the build worker gave (`shown`), in the page. */
export function diagnosticText(diagnostic: Diagnostic): string {
  const text: unknown = Reflect.get(diagnostic, "text");
  if (typeof text !== "string") throw new Error(`a diagnostic with no text: ${diagnostic.message}`);
  return text;
}

/** A question of the build worker about the workspace: its prebuilt bundle (null for a `.zip`
 * that needs browser bundling), its name, the text or bytes of a file, or the subfolders of a
 * folder. */
export type FilesQuestion =
  | { kind: "bundle" }
  | { kind: "name" }
  | { kind: "read"; path: string }
  | { kind: "bytes"; path: string }
  | { kind: "list"; folder: string };

/** The answer to a `FilesQuestion`, by its kind. */
export type FilesAnswer =
  | { kind: "bundle"; result: Either<Diagnostic[], WorkspaceBundle> | null }
  | { kind: "name"; name: string | null }
  | { kind: "read"; text: string | null }
  | { kind: "bytes"; bytes: Uint8Array | null }
  | { kind: "list"; names: string[] };

/** Page to build worker. */
export type ToBuild =
  /** The videos to list. */
  | { kind: "list"; id: number }
  /** Watch video `name`: the states of its build come back with `watch`, the number of this
   * watch. */
  | { kind: "watch"; watch: number; name: string }
  | { kind: "seek"; name: string; place: Place }
  /** The viewer chose a video that the files do not have yet: the build stops after its request
   * in progress, so the worker is free for the next list and watch. */
  | { kind: "halt" }
  /** The files changed, with the player at `place` of its timeline: the build starts its loop
   * there. */
  | { kind: "refresh"; place: Place }
  | { kind: "files"; id: number; answer: FilesAnswer }
  /** The port to the narrator worker (src/narrator/start.ts), one time when the page opens. */
  | { kind: "narrator"; port: MessagePort };

/** The state of a build without its chapters (they come apart, only when they change) and without
 * its timing warnings (`aula check` and `aula preview` print those; the player does not show them). */
type StateMessage = Omit<BuildState, "chapters" | "warnings">;

/** A drawing of a chapter as it goes to the page: its Lottie animation in parts (lottie-parts.ts),
 * and the place of each cue. A cue whose `keep` is a number keeps the sound of that cue of the
 * chapter that the page has: its sound does not come again. */
export interface DrawingMessage extends Omit<BuiltChapter, "animation" | "cues"> {
  lottie: string[];
  cues: { at: number; length: number; keep: number | null; music?: { fadeIn: number } }[];
}

/** The sound of cue `cue` of chapter `chapter`. */
export interface SoundMessage {
  chapter: number;
  cue: number;
  samples: Float32Array<ArrayBuffer>;
}

/** The steps of a project load that the worker tells the page. */
export type LoadStage = "engine" | "project";

/** Build worker to page. */
export type FromBuild =
  | { kind: "listed"; id: number; videos: Either<Diagnostic[], Video[]> }
  /** The new state of the build of watch `watch`: its `count` chapters, each new drawing of a
   * chapter by its index (undefined: not drawn), then each new sound of a cue. The build posts
   * each drawing one time and each sound one time, and transfers the samples. */
  | {
      kind: "state";
      watch: number;
      state: StateMessage;
      count: number;
      drawings: [number, DrawingMessage | undefined][];
      sounds: SoundMessage[];
    }
  | { kind: "files"; id: number; tree: number; question: FilesQuestion }
  /** The first project load (and `loadEngine`) finished: the page starts the narrator worker now
   * so its download does not compete with `esbuild` and the engine's WebAssembly. */
  | { kind: "narrator" }
  /** A step of the load of a project: esbuild is ready, the engine is ready, the project's code
   * ran. The page's splash shows them (src/splash/). */
  | { kind: "stage"; stage: LoadStage }
  /** An error that went up in the build worker: the app stops with it. Its stack is at the
   * original places of the workspace's files. */
  | { kind: "error"; message: string; stack: string };
