// The DIY capabilities of the aula tools: every effect (files, drawing, the network) is a
// service that `bare/run.ts` provides once and tests replace with plain fakes. Values built from them
// (the engine of a run) are functions of the bag, kept in its `runStorage`. The time and the log are
// root capabilities of aula-engine (`aula-engine/capability`).

import type { Capability } from "@beff/diy";

import type {
  CueTime,
  Diagnostic,
  Either,
  MeasuredCue,
  ModuleGraph,
  NarrationLanguage,
  Script,
  Sentence,
  VideoText,
} from "aula-engine";
import type { Clip, DeclaredRepository, Pictures, Ran, TypesVideos } from "aula-engine/site";
import type { CommandName } from "aula-engine/command";
import type { VoiceDownload } from "aula-voice";

import type { ChapterAnswer, ChapterCall, ChapterStart } from "./chapter-isolates.ts";

/** The project of a run, for its commands: the folder with its `aula.json`, its modules (ADR 16) and the check of its types (ADR 51). The
 * native code has it, one for all the isolates of the run. A path is from the root of the tree, which has the folder. */
export interface CommandProject {
  /** Opens the project in the folder `folder` (absolute) for `command`, and starts the check of its types: a run opens one.
   * A Left is why the command cannot run: another version of aula (ADR 15), a problem of `aula.json`, or the type errors.
   *
   * The code of the project runs at the same time as the check, and what it prints or writes waits for the answer. A type
   * error ends the run. The program then runs again, with no code of the project: this call gives the errors. */
  readonly open: (folder: string, command: CommandName) => Either<Diagnostic[], DeclaredRepository>;
  /** Gives the check of the types the videos, after the code of the entry ran: it does not check a video that the command
   * does not use. */
  readonly use: (videos: TypesVideos) => void;
  /** The modules that the run loaded. */
  readonly graph: () => ModuleGraph;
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

/** Runs work on chapters in other isolates of the run: each one starts with `start`, which gives the function of the
 * calls. The calls run at the same time, as far as the cores and the memory hold them. `printed` is what the code of the
 * chapters wrote in the call, to stdout or to stderr (`message`). */
export type IsolatesCapability = Capability<
  "isolates",
  (start: ChapterStart) => (call: ChapterCall) => Promise<{
    readonly value: ChapterAnswer["value"];
    readonly printed: readonly { readonly message: boolean; readonly text: string }[];
  }>
>;

/** Draws frames of a scene to pictures. */
export interface Drawing {
  /** Writes the pictures of the page of `job`: each tile as `<out>/<folder>/<name>.png`, and the contact
   * sheet `<out>/<folder>/<file>` that tiles them. Gives the path of the sheet. */
  readonly pictures: (job: Pictures) => Promise<string>;
  /** The PNG file of the first frame of the scene file `scene`: a thumbnail. */
  readonly firstFrame: (scene: string) => Promise<Uint8Array>;
  /** Draws the frames of `job` and gives them to ffmpeg, which encodes them to the file `job.out`. Gives
   * how ffmpeg ended, as `FfmpegCapability` does. */
  readonly clip: (job: Clip) => Promise<Ran | null | undefined>;
}
export type DrawCapability = Capability<"draw", Drawing>;

/** Runs ffmpeg with `args` and an empty stdin. Null when ffmpeg is not on the PATH. */
export type Ffmpeg = (args: readonly string[]) => Promise<Ran | null | undefined>;
export type FfmpegCapability = Capability<"ffmpeg", Ffmpeg>;

/** The path of a hosted file of aula in the asset cache, from its SHA-256. A missing file comes from its host, or from the
 * aula-cloud install `cloud`, and a run asks for it one time. A Left is why it cannot be had. */
export type HostedPath = (call: {
  sha256: string;
  cloud: string | null | undefined;
}) => Promise<Either<Diagnostic, string>>;
export type HostedCapability = Capability<"hosted", HostedPath>;

/** The live voice of a language. Its files come from their hosts, or from the aula-cloud install `cloud`. */
export interface VoiceCall {
  readonly language: NarrationLanguage;
  readonly cloud: string | null | undefined;
}

/** The narration in native code: the G2P, the voice model and the places of the words. The sentences run at the same time,
 * as far as the cores hold them. Each call first gets the model files that it needs. A Left is why the text or the speech cannot be made. Only the first isolate of a run
 * has it. */
export interface NativeVoice {
  /** The most sentences that run at the same time: what the cores and the memory hold. */
  readonly atOnce: number;
  /** Gets the weight file of the voice. A Left is why it cannot be had. */
  readonly files: (call: VoiceCall) => Promise<Either<VoiceDownload, null | undefined>>;
  /** The narration script of a video from its written text, with the problems of the text. */
  readonly script: (call: VoiceCall, text: VideoText) => Promise<Either<Diagnostic, Script>>;
  /** The speech of a sentence, in the asset cache after the first call. */
  readonly speak: (
    call: VoiceCall,
    sentence: Sentence,
  ) => Promise<Either<Diagnostic, { samples: Float32Array; words: number[] }>>;
  /** The cue of `sentences` with `pause` seconds between them, measured in its audio, in the asset cache after the first
   * call. */
  readonly measure: (
    call: VoiceCall,
    sentences: readonly Sentence[],
    pause: number,
  ) => Promise<Either<Diagnostic, MeasuredCue>>;
  /** The predicted time of the cue of `sentences`, or null when a sentence has nothing to say. The asset cache has the
   * time of each sentence after the first call. */
  readonly predict: (
    call: VoiceCall,
    sentences: readonly Sentence[],
    pause: number,
  ) => Promise<Either<Diagnostic, CueTime | null | undefined>>;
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

/** Whether the system asked the command to end (`SIGTERM`). From the first call, the signal does not kill the command:
 * the command ends its work. */
export type StoppingCapability = Capability<"stopping", () => boolean>;
