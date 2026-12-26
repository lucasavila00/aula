// The DIY capabilities of the aula tools: every effect (files, drawing, the network) is a
// service that `bare/run.ts` provides once and tests replace with plain fakes. Values built from them
// (the engine of a run) are functions of the bag, kept in its `runStorage`. The time and the log are
// root capabilities of aula-engine (`aula-engine/capability`).

import type { Capability } from "@beff/diy";

import type {
  BuildCheck,
  ChapterCheck,
  ChapterDraws,
  ChapterText,
  CheckedChapters,
  CheckEnd,
  CheckFinding,
  Diagnostic,
  Either,
  LoadedVideo,
  MeasuredCue,
  NarrationLanguage,
  PlacedVideo,
  PreviewCheck,
  PreviewJob,
  PreviewTargetPlan,
  PreviewTiming,
  ProjectChecked,
  Script,
  Sentence,
  VideoRun,
  VideoText,
} from "aula-engine";
import type { Clip, DeclaredRepository, Pictures, Ran, TypesVideos } from "aula-engine/site";
import type { CommandName } from "aula-engine/command";
import type { ChapterDraw } from "./chapter-work.ts";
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

/** What a work on chapters gave. */
interface ChaptersAnswer<T> extends Answer<T> {
  /** The drawings, each what a step gave (`chapterStep`). */
  readonly drawn: readonly Either<Diagnostic[], ChapterDraw>[];
}

/** The work on the chapters of a video. The program does it: the steps of the chapters (`chapterStep`) in
 * other isolates of the run, at the same time as far as the cores and the memory hold them, and the times of the
 * narration. */
export interface Chapters {
  /** Reads chapters, and runs them in order with no clock. With no error, it then draws them on the predicted times of
   * their narration (#1362, #1384: the duration predictor of the live voice alone, with no sound). */
  readonly check: (call: ChapterCheck) => Promise<ChaptersAnswer<CheckedChapters>>;
  /** Draws chapters on a narration that the caller has. */
  readonly draw: (call: ChapterDraws) => Promise<ChaptersAnswer<unknown>>;
}
export type ChaptersCapability = Capability<"chapters", Chapters>;

/** The check of the open project. The program does it (crates/aula-check and crates/aula-runtime/src/checking.rs). `aula
 * check` and `aula timeline` are not here: they do not use JavaScript for their work. */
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
  /** The check of `aula export`: each open move is an error. `loaded` is the video `id` (`loadedData`). */
  readonly export: (id: string, loaded: LoadedVideo) => Promise<Answer<CheckEnd>>;
  /** The findings of a project that does not load, as the metadata file of a build has them. */
  readonly findings: (problems: readonly Diagnostic[]) => readonly CheckFinding[];
  /** What `aula preview` of the targets `given` needs, before the chapters load. `names` are the names or the numbers of the
   * chapters, the title card first. A Left is a wrong target. */
  readonly previewTargets: (
    names: readonly string[],
    given: readonly string[],
  ) => Either<Diagnostic, PreviewTargetPlan>;
  /** The jobs of `aula preview`. `texts` has the text of each chapter, from 1: null for one that is not checked. */
  readonly previewJobs: (
    names: readonly string[],
    given: readonly string[],
    texts: readonly (ChapterText | null | undefined)[],
  ) => Either<Diagnostic, readonly PreviewJob[]>;
  /** The last lines of `aula preview`: the errors and the count line when an error stopped it, or one line for each chapter
   * folder of `written`, the thumbnail, and the count line when a count is not 0. */
  readonly previewEnd: (
    checked: PreviewCheck,
    timing: readonly PreviewTiming[],
    written: readonly string[],
    thumbnail: string | null | undefined,
  ) => CheckEnd;
}
export type ChecksCapability = Capability<"checks", Checks>;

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
  readonly files: (call: VoiceCall) => Promise<Either<Diagnostic, null | undefined>>;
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
