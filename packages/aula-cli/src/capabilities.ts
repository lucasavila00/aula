// The DIY capabilities of the aula tools: every effect (files, drawing, the network) is a
// service that `bare/run.ts` provides once and tests replace with plain fakes. Values built from them
// (the engine of a run) are functions of the bag, kept in its `runStorage`. The time and the log are
// root capabilities of aula-engine (`aula-engine/capability`).

import type { Capability } from "@beff/diy";

import type {
  BuildCheck,
  BuildSave,
  CheckFinding,
  Diagnostic,
  Either,
  NarrationLanguage,
  PlacedVideo,
  ProjectChecked,
  SavedFiles,
  Script,
  VideoRun,
  VideoText,
} from "aula-engine";
import type { DeclaredRepository, TypesVideos } from "aula-engine/site";
import type { CommandName } from "aula-engine/command";
import type { Steps } from "./steps.ts";

/** The project of a run, for its commands: the folder with its `aula.json`, its modules (ADR 16) and the check of its types (ADR 51). The
 * native code has it, one for all the isolates of the run. A path is from the root of the tree, which has the folder. */
export interface CommandProject {
  /** Opens the project in the folder `folder` (absolute) for `command`, and starts the check of its types: a run opens one.
   * A Left is why the command cannot run: another version of aula (ADR 15), a problem of `aula.json`, or the type errors.
   *
   * The code of the project runs at the same time as the check, and what it prints or writes waits for the answer. A type
   * error ends the run. The program then runs again, with no code of the project: this call gives the errors. */
  readonly open: (folder: string, command: CommandName) => Either<Diagnostic[], DeclaredRepository>;
  /** What the `aula.json` of the open project declares: another isolate of the run asks for it. */
  readonly declared: () => DeclaredRepository;
  /** Gives the check of the types the videos, after the code of the entry ran: it does not check a video that the command
   * does not use. */
  readonly use: (videos: TypesVideos) => void;
  /** The error `chapter-static-import` of each chapter of `videos` that loads with the entry, or with a lazy part that is not
   * a chapter (a thumbnail): those of each video, in the order of `videos`. */
  readonly staticChapters: (videos: readonly PlacedVideo[]) => readonly (readonly Diagnostic[])[];
  /** The path on the disk of a picture or a clip, by its name in the messages. */
  readonly file: (name: string) => string;
}
export type CommandProjectCapability = Capability<"commandProject", CommandProject>;

/** The open project, for all the code that loads it: also that of a drawing and of the other isolates. */
export interface Project {
  /** Imports the entry: the exports of the entry module and of the theme module of `aula.json` (`entryVideos`). An import
   * reads its file: a module that nothing imports is never read. */
  readonly load: () => Promise<unknown>;
  /** The name of a file in the messages, or null for a file of aula. */
  readonly name: (path: string) => string | null | undefined;
  /** The file, the line and the column of a place in the code of a module, from its URL. Null for a module that is not one
   * of the project. */
  readonly place: (
    url: string,
    line: number,
    column: number,
  ) => readonly [file: string, line: number, column: number] | null | undefined;
  /** The size of the picture, the clip or the font `path`, or null when no import of the run loaded it. */
  readonly mediaSize: (path: string) => number | null | undefined;
  readonly readMedia: (path: string) => Uint8Array;
}
export type ProjectCapability = Capability<"project", Project>;

/** What a work of the program with the code of the project gave. */
export interface Answer<T> {
  readonly value: Either<Diagnostic[], T>;
  /** What the code of the chapters wrote, to stdout or to stderr (`message`), in the order of the steps and of the
   * chapters. */
  readonly printed: readonly { readonly message: boolean; readonly text: string }[];
}

/** The check of the open project, and the saved files of its videos. The program makes them (crates/aula-check and
 * crates/aula-runtime/src/checking.rs) for `aula build`. The other commands that check or draw a project do not use
 * JavaScript for their work. */
export interface Checks {
  /** The ids of the videos of a command, from the ids `videos` of the project. A Left is a wrong `--video`. */
  readonly runVideos: (run: VideoRun, videos: readonly string[]) => Either<Diagnostic, readonly string[]>;
  /** The check of `aula build`. `steps` does the steps that run the code of the project. `line` gets each line of the
   * progress, or with `working` a line that says only that the check goes on. */
  readonly project: (
    build: BuildCheck,
    steps: Steps,
    line: (line: string, working: boolean) => void,
  ) => Promise<Answer<ProjectChecked>>;
  /** Writes the saved files of the videos of `aula build` into a folder (crates/aula-runtime/src/checking/saving.rs). */
  readonly save: (
    build: BuildSave,
    steps: Steps,
    line: (line: string, working: boolean) => void,
  ) => Promise<Answer<SavedFiles>>;
  /** The findings of a project that does not load, as the metadata file of a build has them. */
  readonly findings: (problems: readonly Diagnostic[]) => readonly CheckFinding[];
}
export type ChecksCapability = Capability<"checks", Checks>;

/** Draws frames of a scene to pictures. */
export interface Drawing {
  /** The PNG file of the first frame of the scene file `scene`: a thumbnail. */
  readonly firstFrame: (scene: string) => Promise<Uint8Array>;
}
export type DrawCapability = Capability<"draw", Drawing>;

/** The path of a hosted file of aula in the asset cache, from its SHA-256. A missing file comes from its host, or from the
 * aula-cloud install `cloud`, and a run asks for it one time. A Left is why it cannot be had. */
export type HostedPath = (call: {
  sha256: string;
  cloud: string | null | undefined;
}) => Promise<Either<Diagnostic, string>>;
export type HostedCapability = Capability<"hosted", HostedPath>;

/** The narration of a language. Its files come from their hosts, or from the aula-cloud install `cloud`. */
interface VoiceCall {
  readonly language: NarrationLanguage;
  readonly cloud: string | null | undefined;
}

/** The narration in native code. Only the first isolate of a run has it. */
export interface NativeVoice {
  /** The narration script of a video from its written text, with the problems of the text. The call first gets the model
   * file of the G2P. A Left is why the text cannot be read. */
  readonly script: (call: VoiceCall, text: VideoText) => Promise<Either<Diagnostic, Script>>;
}
export type NativeVoiceCapability = Capability<"nativeVoice", NativeVoice>;

/** The version of aula, the system's temporary folder (the work files of one command), and the address of the server that
 * builds (`cloud`). */
interface EnvLike {
  version: string;
  temp: string;
  cloud: string | null | undefined;
}
export type EnvCapability = Capability<"env", EnvLike>;
