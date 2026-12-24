// The data of a video build that a player shows: the state of a video's build, and the build's
// interface and capabilities.

import type { Capability } from "@beff/diy";

import type {
  CaptionBlock,
  Diagnostic,
  Sentence,
  SentenceSpeech,
  TimedVideo,
  VideoChapter,
  SceneFile,
} from "aula-engine";
import type { NarrationLanguage, Family, Theme } from "@beff/aula";
import type { MusicMix } from "aula-music";

/** A piece of the final sound of a prebuilt voice, at the speed and the rate of the player. The pieces follow each other
 * with no gap. */
export interface HeardPiece {
  /** Its place in the row of the pieces. */
  index: number;
  /** Its first sample in the sound of the player. */
  start: number;
  samples: Float32Array<ArrayBuffer>;
  /** The part of the video that it plays, in seconds. */
  part: { start: number; end: number };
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

/** One cue of a drawn chapter: whether its speech is in the audio of the chapter. Its place is in
 * the video timeline (`BuildState.video`). */
export interface Cue {
  /** True when the narrator spoke it: its speech is in `BuiltChapter.sound`. Until then, the
   * audio of the chapter has silence in its place. */
  spoken: boolean;
  /** The sentences of its text (at least 1): the narrator speaks them in order. */
  sentences: number;
}

/** One drawn chapter: its scene (crates/aula-scene), drawn on the narrator's clock, its cues and
 * its audio. The scene can be longer than the narration: a move that starts before the narrated end
 * runs to its end. Its times (its start, its cues and its clips) are in the video timeline
 * (`BuildState.video`). The build replaces these objects and never changes one. */
export interface BuiltChapter {
  /** The scene, which the sampler reads (aula-engine), with its pictures. */
  scene: SceneFile;
  /** The size of the frame of the scene in pixels: the page has no sampler, and takes the aspect
   * ratio of its picture from this. */
  width: number;
  height: number;
  /** The samples per second of `sound`: the rate of the player's sound (`localVideos`); 0 before
   * the player gives it (then the chapter has no sound). */
  soundRate: number;
  cues: Cue[];
  /** The audio of the chapter, mixed by the engine (`chapterMixer` of aula-music): the
   * speech of each spoken cue and the music, with every fade and duck. Mono samples at `soundRate`. It
   * starts at sample 0 of the chapter, and it is 2 seconds longer than the chapter when the music
   * crossfades into the next chapter. It is at the build's speed (`BuildState.speed`): at speed `k`
   * it is stretched to `1 / k` of that length, with the same pitch (#1151). A new spoken cue gives
   * a new mix. Undefined while the stems of the music load, and after a change of the speed until
   * the build mixes it again. Undefined with a prebuilt voice: its sound is in `BuildState.pieces`. */
  sound: Float32Array<ArrayBuffer> | undefined | null;
  /** The background of the theme, around the clips of its `embed` items. */
  background: string;
  /** True for a drawing on the clocks of a voice that no longer speaks the video: after a change
   * of voice, the build keeps it for its picture, with no sound, until it draws the chapter again
   * with the new voice. The player shows it and waits. */
  stale: boolean;
}

/** The build error when the chosen name is not in the list (a rename,
 * a removal, or an empty list). The player shows it and keeps the app running. */
export const NOT_LISTED_CODE = "not-listed";

/** A caption block that the player reads: the page has the times of a block, and not its frames. */
export type PlayedCaption = Omit<CaptionBlock, "from" | "to">;

/** The video timeline that the player reads (`videoTimeline` of the engine): the start and the
 * end of each chapter, of its cues and of its clips, and its caption blocks. The frames of the
 * scene are not in it: the page asks the render worker for a time, not a frame. */
export interface PlayedVideo extends Omit<TimedVideo, "chapters"> {
  chapters: (Omit<VideoChapter, "captions" | "frames"> & { captions: PlayedCaption[] })[];
}

/** The state of a video's build. */
export interface BuildState {
  /** True while the build runs. */
  building: boolean;
  /** The position of the build: the place of the last seek, or of the player at the last
   * new setting. The build makes the video in a window after it. When the build stops
   * (`building` false, no errors), `BUFFER` seconds after it are ready: else the player waits
   * there for a build that does nothing. */
  place: Place;
  /** The video timeline (`videoTimeline` of the engine): a chapter that was never drawn has the
   * length of the engine's estimate from its text. With a prebuilt voice, each one has its exact length. */
  video: PlayedVideo;
  /** The chapters, with their start seconds: the titles, and the starts of `video`. */
  timeline: TimelineChapter[];
  /** The end of `video`, in seconds. */
  duration: number;
  /** The sample of the player's sound where each chapter starts (`soundStart` of the engine), at
   * `speed` and at the rate of the player's sound; 0 before the player gives its rate. */
  soundStarts: number[];
  /** The diagnostics of the repository's code that stopped the build; empty when none did. */
  errors: Diagnostic[];
  /** The files that the video needs before its first sound, while they load: `done` of `total`
   * stems of its music. Null when every one is loaded (always for a video with no music). The
   * player does not start before. */
  stems: { done: number; total: number } | null | undefined;
  /** The voice that speaks the video (`VoiceLike.effective`), "" before the build knows it: the
   * Info dialog of the player names it. */
  voice: string;
  /** The speed of the player that the build mixes the sound at (`localVideos`, #1151): each sound
   * of `chapters` is at it. */
  speed: number;
  /** The fields of the project's theme that give the video's value of a setting of the player
   * (#1158): its narrator (the voice of "Use initial"), its captions and its pauses. Null before the build
   * loads the project. */
  theme: PlayerTheme | null | undefined;
  /** The warnings of the built chapters: a warning at each move that the narration waits for
   * 1 second or more. */
  warnings: Diagnostic[];
  /** The text of each paragraph of each chapter, by index (the title card first, with none): the
   * written words of its `say` items (`paragraphsOf`). There for every chapter as
   * soon as the project is read. The article of the app shows them (#1283): it
   * waits for this, as the player waits for its timeline. */
  paragraphs: string[][];
  /** The text of the video as Markdown (`videoMarkdown` of the engine), from the same script
   * as `paragraphs`: the article view shows it (`#markdown`). Empty before the project is
   * read. */
  markdown: string;
  /** Each drawn chapter, by index; undefined before it is drawn. */
  chapters: (BuiltChapter | undefined | null)[];
  /** The final sound of a prebuilt voice around the position, at `speed` and at the rate of the player: the pieces that
   * are made, in order. Null for a voice that speaks in the browser: its sound is in `chapters`. */
  pieces: HeardPiece[] | null | undefined;
  /** Each chapter that is not drawn (or drawn with the voice before a change), by index: `done` of
   * its `total` sentences have their speech. The clock of a cue is its speech, so the drawing of the
   * chapter waits for every one, and the player names this wait: the speech, not the drawing. Null
   * for a drawn chapter, and on a prebuilt page. */
  speeches: ({ done: number; total: number } | null | undefined)[];
}

/** The pauses of the narration (`theme.narration`): the seconds between two paragraphs and between
 * two sentences of a paragraph. */
export type Pauses = Pick<Theme["narration"], "paragraphPauseSeconds" | "sentencePauseSeconds">;

/** The fields of a theme that give the video's value of a setting of the player (#1158), and the text of the notice of the run (`run-notice`: the notice
 * of the voice, then the notice of the video), null for none: the page shows it, and a clip stops
 * above its band. */
export interface PlayerTheme {
  narrator: string;
  prebuiltVoices: readonly string[];
  /** The language of the narration of the video (#1429): the repository's `aula.json` language. */
  language: NarrationLanguage;
  captions: Theme["captions"];
  /** Null on a prebuilt page: its pauses are in the saved sound. */
  pauses: Pauses | null | undefined;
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

/** The build of the repository's videos, which runs while a video plays. */
export interface BuildLike {
  /** Builds `name`, and gives its state to `watcher` until the next watch, also after the build
   * ends: after a new setting, the build draws the chapters again and speaks the new sentences. The build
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

/** The narrator of the build: the voices in the workers of the page (aula-player's narrator/port.ts). A narrator gets
 * one sentence, and no setting of the player. A result is null when the build no longer needs it (the viewer chose another voice). */
export interface VoiceLike {
  /** The speech of `sentence` in `language` with `voice`. */
  speak(sentence: Sentence, language: NarrationLanguage, voice: string): Promise<SentenceSpeech | null | undefined>;
  /** The number of workers that speak a voice of `family` at the same time: the build has at
   * most this many requests in work. */
  workers(family: Family): number;
}
export type VoiceCapability = Capability<"voice", VoiceLike>;
