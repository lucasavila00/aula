// The DIY capabilities of the aula tools: every effect (files, drawing, the network) is a
// service that `bare/run.ts` provides once and tests replace with plain fakes. Values built from them
// (the type check of a run) are functions of the bag, kept in its `runStorage`. The time and the log are
// root capabilities of aula-engine (`aula-engine/capability`).

import type { Capability } from "@beff/diy";

import type {
  CommandName,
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
import type { Clip, ModulesInput, Pictures, Ran, TypesInput, TypesVideos } from "aula-engine/site";
import type { VoiceDownload } from "aula-voice";

import type { ChapterAnswer, ChapterCall, ChapterStart } from "./chapter-isolates.ts";

/** The check of the types of a run (ADR 51), on another thread. */
interface TypeCheck {
  /** Starts it for the open repository: a promise of the type errors, which has no value while the types are correct. The
   * entry runs first. From then on, the `import()` of each lazy part checks the types of the entry, of the part and of the
   * files that they import, and then runs the code of the part. After a type error it does not go on: the command ends
   * with these errors. */
  readonly start: (
    input: Pick<TypesInput, "root" | "folder" | "entry" | "text" | "stdin">,
  ) => Promise<readonly Diagnostic[]>;
  /** Gives it the videos, after the code of the entry ran: it does not check a video that the command does not use. */
  readonly use: (videos: TypesVideos) => void;
  /** A promise that has its value when the types of all that loaded are correct, also when no lazy part loaded. */
  readonly checked: () => Promise<void>;
}
export type TypeCheckCapability = Capability<"typeCheck", TypeCheck>;

/** The modules of the repository of a run. An import reads its file: a module that nothing imports is never read. */
interface RepositoryModules {
  /** Gives the run its repository, for all its isolates. */
  readonly open: (input: Omit<ModulesInput, "provided">) => void;
  /** Imports the module `path` of the open repository. */
  readonly load: (path: string) => Promise<unknown>;
  /** The file, the line and the column of a place in the code of a module, from its URL. Null for a module that is not one
   * of the repository. */
  readonly original: (
    url: string,
    line: number,
    column: number,
  ) => readonly [file: string, line: number, column: number] | null | undefined;
  /** The modules that the run loaded. */
  readonly graph: () => ModuleGraph;
}
export type RepositoryModulesCapability = Capability<"repositoryModules", RepositoryModules>;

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

/** The error of a repository whose aula packages have another version than the program (ADR 15), or null. It also starts the
 * notice of a later version of aula, which the program prints at the end of the run. */
export type CheckVersion = (command: CommandName, repository: string) => Diagnostic | null | undefined;
export type CheckVersionCapability = Capability<"checkVersion", CheckVersion>;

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

/** All the text on stdin of the command: empty when a person can type there. */
export type StdinCapability = Capability<"stdin", () => string>;

/** Whether the system asked the command to end (`SIGTERM`). From the first call, the signal does not kill the command:
 * the command ends its work. */
export type StoppingCapability = Capability<"stopping", () => boolean>;
