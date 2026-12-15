// The data of a video build that a player shows: the videos, the state of a video's build, and
// the build's interface and capabilities.

import type { Capability } from "@beff/diy";

import type { Either, Diagnostic, ScriptCue } from "aula-engine";
import type { NarrationLanguage, Theme, Voice } from "@beff/aula";
import type { ViewName } from "./views.ts";
import type { CaptionText, Speech, Subtitle } from "aula-voice";
import type { MusicMix, StemFile } from "aula-music";

/** One video the page lists: a project. */
export interface Video {
  /** Its id (`AulaVideo({ id })`): its URL. */
  id: string;
  title: string;
  /** The text of its first paragraph: the list of its series page and its Open Graph text show
   * it. Null when it has none. */
  description: string | null | undefined;
  /** The count of its chapters, the title card not included. */
  chapters: number;
  /** Its views (`viewsOf`): the player, and each other view (`VIEWS`) that its theme leaves on. */
  views: ViewName[];
}

/** One series the page lists: a playlist of videos, in order. */
export interface Series {
  /** Its id (`AulaSeries({ id })`): the URL of its page in a library. */
  id: string;
  title: string;
  description: string | null | undefined;
  videos: Video[];
}

/** What a site lists: the kind of its root, its title and description, and its series. A series
 * with no listed video (each a draft) is not in it. */
export interface Listing {
  /** What the entry module exports: a library (the root is the landing page), a series (the root
   * is its page) or a video (the root is its player). */
  root: "library" | "series" | "video";
  title: string;
  description: string | null | undefined;
  series: Series[];
}

/** One chapter of the player's timeline: the title card or a chapter. */
export interface TimelineChapter {
  title: string;
  /** Its start, in video seconds. */
  start: number;
}

/** A place in the video: a chapter and the seconds from its start. */
export interface Place {
  chapter: number;
  seconds: number;
}

/** One cue of a drawn chapter: its place, and whether its speech is in the audio of the chapter. */
export interface Cue {
  /** The sample of the chapter where its sound starts. */
  at: number;
  /** The samples of its sound, with the waits inside it. */
  length: number;
  /** True when the narrator spoke it: its speech is in `BuiltChapter.sound`. Until then, the
   * audio of the chapter has silence in its place. */
  spoken: boolean;
  /** The sentences of its text (at least 1): the narrator speaks them in order. */
  sentences: number;
}

/** A clip of an `embed` item in a drawn chapter: it plays from sample `at` of the chapter (the
 * silence of its wait) for `seconds`. */
interface BuiltEmbed {
  /** The file, a path from the workspace root. */
  path: string;
  /** The picture of a sound. */
  image?: string | null | undefined;
  kind: "video" | "sound";
  /** The background of the theme, around the clip. */
  background: string;
  at: number;
  seconds: number;
}

/** One drawn chapter: its scene (crates/aula-scene), drawn on the narrator's clock, its cues and
 * its audio. The scene can be longer than the narration: a move that starts before the narrated end
 * runs to its end. The build replaces these objects and never changes one. */
export interface BuiltChapter {
  /** The bytes of the scene, which the sampler reads (aula-engine). 60 frames a
   * second. */
  scene: Uint8Array<ArrayBuffer>;
  /** The samples per second of the narration: the unit of `length` and of the places of the
   * cues. */
  rate: number;
  /** The samples per second of `sound`: the rate of the player's sound (`localVideos`); 0 before
   * the player gives it (then the chapter has no sound). */
  soundRate: number;
  /** The samples of the chapter, with its waits. */
  length: number;
  cues: Cue[];
  /** The audio of the chapter, mixed by the engine (`chapterMixer` of aula-voice): the
   * speech of each spoken cue and the music, with every fade and duck. Mono samples at `soundRate`. It
   * starts at sample 0 of the chapter, and it is 2 seconds longer than the chapter when the music
   * crossfades into the next chapter. It is at the build's speed (`BuildState.speed`): at speed `k`
   * it is stretched to `1 / k` of that length, with the same pitch (#1151). A new spoken cue gives
   * a new mix. Undefined while the stems of the music load, and after a change of the speed until
   * the build mixes it again. */
  sound: Float32Array<ArrayBuffer> | undefined | null;
  embeds: BuiltEmbed[];
  /** Caption blocks for this chapter, on the picture clock (waits included). */
  captions: Subtitle[];
  /** True for a drawing on the clocks of a voice that no longer speaks the video: after a change
   * of voice, the build keeps it for its picture, with no sound, until it draws the chapter again
   * with the new voice. The player shows it and waits. */
  stale: boolean;
}

/** A measure of the work of the voice on one cue (#1394): the seconds that its worker took to make
 * the speech (`work`), the length of the speech (`seconds`), and the same two of the aula-voice
 * speech of the cue that the same call made (`reference`). `id` grows for the whole page load. */
export interface Measure {
  id: number;
  work: number;
  seconds: number;
  reference: { work: number; seconds: number };
}

/** How fast the voice of the video speaks on this device (#1394): its workers, and the last
 * measures of its cues (`Measure`), for the notice of a slow voice only. Empty for aula-voice. */
export interface VoicePace {
  workers: number;
  cues: Measure[];
}

/** The state of a video's build. */
export interface BuildState {
  /** True while the build runs. */
  building: boolean;
  /** The position of the build: the place of the last seek, or of the player at the last edit or
   * change of the voice. The build makes the video in a window after it. When the build stops
   * (`building` false, no errors), `BUFFER` seconds after it are ready: else the player waits
   * there for a build that does nothing. */
  place: Place;
  /** The chapters, with their start seconds: a chapter that is not drawn has the length of the
   * engine's estimate from its text. */
  timeline: TimelineChapter[];
  duration: number;
  /** The diagnostics of the workspace's code that stopped the build; empty when none did. */
  errors: Diagnostic[];
  /** The files that the video needs before its first sound, while they load: `done` of `total`
   * stems of its music. Null when every one is loaded (always for a video with no music). The
   * player does not start before. */
  stems: { done: number; total: number } | null | undefined;
  /** The voice that speaks the video (`VoiceLike.effective`): the build tag of the player names
   * it. */
  voice: Voice;
  /** The speed of the player that the build mixes the sound at (`localVideos`, #1151): each sound
   * of `chapters` is at it. */
  speed: number;
  /** The fields of the project's theme that give the video's value of a setting of the player
   * (#1158): its narrator (the voice of "Use recommended"), its captions and its pauses. Null before the build
   * loads the project. */
  theme: PlayerTheme | null | undefined;
  /** The warnings of the built chapters: a warning at each move that the narration waits for
   * 1 second or more. */
  warnings: Diagnostic[];
  /** The caption blocks of each chapter, by index, from its text: there for every chapter as soon
   * as the project is read, drawn or not. A drawn chapter's `captions` have the same text and
   * words, with times. */
  texts: CaptionText[][];
  /** The text of each paragraph of each chapter, by index (the title card first, with none): the
   * written words of its `say` items (`paragraphText` of markdown.ts). There for every chapter as
   * soon as the project is read, as `texts` is. The article of the app shows them (#1283): it
   * waits for this, as the player waits for its timeline. */
  paragraphs: string[][];
  /** Each drawn chapter, by index; undefined before it is drawn. */
  chapters: (BuiltChapter | undefined | null)[];
  /** Each chapter that is not drawn (or drawn with the voice before a change), by index: `done` of
   * its `total` cues have their speech. The clock of a cue is its speech, so the drawing of the
   * chapter waits for every one, and the player names this wait: the speech, not the drawing. Null
   * for a drawn chapter. */
  speeches: ({ done: number; total: number } | null | undefined)[];
  /** How fast the voice speaks on this device (`VoicePace`): the player tells the viewer when it is too
   * slow (#1394). */
  pace: VoicePace;
}

/** The pauses of the narration (`theme.narration`): the seconds between two paragraphs and between
 * two sentences of a paragraph. */
export type Pauses = Pick<Theme["narration"], "paragraphPauseSeconds" | "sentencePauseSeconds">;

/** The fields of a theme that give the video's value of a setting of the player (#1158), the
 * mode of the video (#1214): a forced mode wins over the player's mode setting, and the colours of
 * the page (#1157): the accent of the page (`theme.page`) and the colour of the player box
 * (`theme.picture.background`), and the text of the notice of the video
 * (`theme.picture.notice`), null for none: the page shows it, and a clip stops above its band. */
export interface PlayerTheme {
  narrator: Voice;
  /** The language of the narration of the video (#1429): the root's `aula.json` language. */
  language: NarrationLanguage;
  captions: Theme["captions"];
  pauses: Pauses;
  mode: Theme["mode"];
  page: Theme["page"];
  background: Theme["picture"]["background"];
  notice: string | null | undefined;
}

/** The player's settings that change what the build makes (#1115): the pauses of the narration
 * (null: the pauses of the theme of the video) and the mix of the music. */
export interface Tuning {
  pauses: Pauses | null | undefined;
  mix: MusicMix;
}

/** What a watch of a build gets. */
export interface BuildWatcher {
  /** Called with the build's state at once, then after each change. */
  changed(state: BuildState): void;
}

/** The build of the workspace's videos, which runs while a video plays. */
export interface BuildLike {
  /** What the site lists; a Left has the diagnostics of the workspace's code. It loads the
   * projects from the files: call it each time the set of files changes. The builds use this load
   * until an edit. */
  list(): Promise<Either<Diagnostic[], Listing>>;
  /** Builds `name`, and gives its state to `watcher` until the next watch, also after the build
   * ends: after an edit, the build draws the chapters again and speaks the changed cues. The build
   * keeps one video: the build of another video stops after its request in progress, and its
   * drawings and sounds are dropped. */
  watch(name: string, watcher: BuildWatcher): void;
  /** The position is at `place`, on the timeline of the player: after a seek, and one time for
   * each second of play. The build makes the cue there next, when it has no speech. A place that
   * gives the build no new work starts nothing and publishes no state. */
  seek(name: string, place: Place): void;
  /** The player plays now (true), or not (false: paused, waiting for the build, ended, or not
   * started, as at the start). While it plays, the build has in work only the requests to the
   * narrator that the next chapters need in time; else it uses all the workers of the voice
   * (#1172). */
  playing(playing: boolean): void;
}
export type BuildCapability = Capability<"build", BuildLike>;

/** The words of a cue that a narrator speaks (`ScriptCue.words`), and its text for a voice that reads
 * text (`plain` and `sentences`). */
type VoiceCue = Pick<ScriptCue, "words" | "plain" | "sentences" | "sentencePause"> & {
  /** The language of the video that speaks the cue (#1429). */
  language: NarrationLanguage;
};

/** The narrator of the build: the voices in the workers of the page (aula-player's narrator/port.ts).
 * The clock of a cue is its speech: the length and the word times of its samples. */
export interface VoiceLike {
  /** The audio and the word times of `cue` with `voice`. */
  speak(cue: VoiceCue, voice: Voice): Promise<Speech>;
  /** The number of workers that speak `voice` at the same time: the build has at most this many
   * requests in work. */
  workers(voice: Voice): number;
}
export type VoiceCapability = Capability<"voice", VoiceLike>;

/** The stems of the music library for the build: the samples of each file (`stemSamples` of
 * aula-voice), fetched from the server or the site. A Left is why a file is not there
 * (for example an HTTP status): the build shows it as an error. */
export interface MusicLike {
  /** `loaded` gets the count of the files that are loaded, after each one. */
  stems(files: readonly StemFile[], loaded: (done: number) => void): Promise<Either<string, Int16Array[]>>;
}
export type MusicCapability = Capability<"music", MusicLike>;
