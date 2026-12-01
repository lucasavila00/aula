// The messages between the page and the build worker (build-worker.ts). The build worker bundles
// the projects, runs the engine, narrates, joins the audio and keeps the speech. The page has
// the files of the workspace (a folder, a zip, the server's routes), the DOM, lottie-web and Web
// Audio. Both sides are aula's code, in the same run: the messages are read as their types.

import type { Either } from "@beff/aula/errors";
import { type Diagnostic, renderDiagnostic } from "@beff/aula/text";
import type { BuildState, BuiltChapter, Video } from "@beff/aula-project";

import type { NarratorState } from "../narrator/choice.ts";
import type { MadeNarrator } from "../narrator/options.ts";

/** A diagnostic with its text, as `renderDiagnostic` of `@beff/aula/text` writes it. The text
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

/** A question of the build worker about the workspace's files: its name (null when there are no
 * files), the text of a file, or the subfolders of a folder. */
export type FilesQuestion = { kind: "name" } | { kind: "read"; path: string } | { kind: "list"; folder: string };

/** The answer to a `FilesQuestion`, by its kind. */
export type FilesAnswer =
  | { kind: "name"; name: string | null }
  | { kind: "read"; text: string | null }
  | { kind: "list"; names: string[] };

/** Page to build worker. */
export type ToBuild =
  /** The videos to list. */
  | { kind: "list"; id: number }
  /** Watch video `name`: the states of its build come back with `watch`, the number of this
   * watch. */
  | { kind: "watch"; watch: number; name: string }
  | { kind: "seek"; name: string; seconds: number }
  /** The player's position, in video seconds: the build draws a chapter after each cue only near
   * it. */
  | { kind: "position"; seconds: number }
  /** The files or the chosen narrator changed. */
  | { kind: "refresh" }
  | { kind: "files"; id: number; answer: FilesAnswer }
  | { kind: "narrator"; key: string; made: MadeNarrator }
  | { kind: "choose"; key: string | null; note: string };

/** The state of a build without its chapters: they come apart, only when they change. */
type StateMessage = Omit<BuildState, "chapters">;

/** A built chapter as it goes to the page: its Lottie animation in parts (lottie-parts.ts). */
export interface ChapterMessage extends Omit<BuiltChapter, "animation"> {
  lottie: string[];
}

/** Build worker to page. */
export type FromBuild =
  | { kind: "listed"; id: number; videos: Either<Diagnostic[], Video[]> }
  /** The new state of the build of watch `watch`: its `count` chapters, and each chapter that
   * changed since the last state, by its index (undefined: not built). The samples of each
   * chapter are transferred. */
  | {
      kind: "state";
      watch: number;
      state: StateMessage;
      count: number;
      chapters: [number, ChapterMessage | undefined][];
    }
  | { kind: "files"; id: number; question: FilesQuestion }
  | { kind: "narrator"; key: string; state: NarratorState }
  /** An error that went up in the build worker: the app stops with it. Its stack is at the
   * original places of the workspace's files. */
  | { kind: "error"; message: string; stack: string };
