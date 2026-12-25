// The player island (#1039, #1281): the player's controls and pictures. markup.ts
// holds its markup, with its Tailwind classes. The UI state
// (src/ui/) shows or hides the controls over the picture. React renders the rest of the page
// (src/pages/): the island keeps what the side column shows (the list of the
// videos, the chosen one, the errors, the chapters, the transcript and the place in them) in the
// store `side`; the side column reads the UI state from its one store (`ui.store`). The island never starts again: a move to
// another video or view keeps it, and another view than the player hides it.
//
// The pictures are on one canvas on the stage, which the render worker (src/render/) controls: the
// page gives it the scene of each chapter and, on each animation frame, the frame to show. The
// worker samples and paints it off the page's thread.

import { createStore, type Store } from "@tanstack/store";

import { copyScene, type Either, FRAME_HEIGHT, type Listing, NOTICE_BAND } from "aula-engine";

import type { ShownDiagnostic } from "./build/protocol.ts";

import type { NarrationCatalog, NarrationLanguage } from "@beff/aula";
import {
  type BuildState,
  type BuiltChapter,
  type PlayedCaption,
  readyEnd,
  type Span,
  type TimelineChapter,
} from "aula-project";
import { fill, plural, type UiStrings } from "./ui-catalog/index.ts";
import type { PlayerPage } from "./capabilities.ts";
import type { RenderLike } from "./render/client.ts";
import type { ShapedCaptions, ToRender } from "./render/protocol.ts";
import type { WaitReason } from "./playback.ts";
import type { CaptionPlace, Clip, Moment, Player, Transcribed, View } from "./player.ts";
import { barStep, chapterAt, clock } from "./timeline.ts";
import type { PageModeSource } from "./page-mode.ts";
import type { ReactPart, SideState, Shell } from "./shell.ts";
import type { PageView } from "./repository-state.ts";

import { Writes } from "./writes.ts";
import { browserEdge, type Outside } from "./ui/edge.ts";
import { find, listen, uiDom } from "./ui/render.ts";
import {
  controlsShown,
  type FocusTarget,
  isMenuKey,
  type ItemId,
  defaultVoice,
  level,
  setting,
  start as startState,
  type UiEvent,
  voiceName,
} from "./ui/state.ts";
import { createUi, type Ui } from "./ui/ui.ts";

/** Focuses `element`, the element of the focus target `target`; none is an error. */
function focusOn(element: HTMLElement | null | undefined, target: FocusTarget): void {
  if (element == null) throw new Error(`the page has no element for the focus target ${target}`);
  element.focus();
}

/** Moves the focus in the player box `player` to `target` (#1554): the settings button, an item
 * of the menu, or the first item of the context menu. The UI state asks for it right after it sets the
 * new state, in the event that changed it: `commit` commits React's render of that state first, so
 * the element is in the DOM. */
export function focusPlayer(player: HTMLElement, target: FocusTarget, commit: () => void): void {
  commit();
  if (target === "settings") focusOn(player.querySelector<HTMLElement>(".settings-button"), target);
  else if (target === "context") focusOn(player.querySelector<HTMLElement>(".context-menu [role=menuitem]"), target);
  else focusOn(player.querySelector<HTMLElement>(`[data-item="${target}"]`), target);
}

/** Seconds that a playing clip can differ from the player's clock before the page seeks it. */
const DRIFT = 0.25;

/** The name of `error` when it carries one: `play()` rejects with a DOMException, whose name says why. */
const errorName = (error: unknown): string =>
  error instanceof DOMException || error instanceof Error ? error.name : "";

/** `error` as text: its name and message, or the value itself when it has neither. */
const errorText = (error: unknown): string => {
  const message = error instanceof DOMException || error instanceof Error ? error.message : String(error);
  const name = errorName(error);
  return name !== "" && name !== "Error" ? `${name}: ${message}` : message;
};

/** The clip that shows now, and whether its failure has been shown. */
interface ShownClip {
  key: string;
  element: HTMLElement;
  media: HTMLMediaElement;
  path: string;
  failed: boolean;
}

/** `done/total`, after a space; nothing when the total is not known. */
const count = ({ done, total }: { done: number; total: number }, unit: string): string =>
  total > 0 ? ` ${String(done)}/${String(total)}${unit}` : "";

/** The text of the loading indicator for `wait`: the step that the player waits for, with its
 * progress when the player knows it. The slides page uses it for its own indicator (#1324):
 * the same words, "Drawing chapter <n>…", when it waits for a chapter to draw. */
export function waitText(wait: WaitReason, strings: UiStrings): string {
  const waits = strings.waits;
  if (wait.kind === "build") return waits.build;
  if (wait.kind === "voice") {
    const share = wait.total > 0 ? Math.floor((100 * wait.received) / wait.total) : 0;
    return fill(waits.voice, { name: wait.name, percent: share });
  }
  if (wait.kind === "start") return fill(waits.voiceStart, { name: wait.name });
  if (wait.kind === "music") return fill(waits.music, { count: count(wait, "") });
  if (wait.kind === "speak") {
    const part = count(wait, plural(waits.cue, wait.total, strings.language));
    return wait.chapter === 0
      ? fill(waits.speakTitleCard, { count: part })
      : fill(waits.speakChapter, { chapter: wait.chapter, count: part });
  }
  if (wait.kind === "draw")
    return wait.chapter === 0 ? waits.drawTitleCard : fill(waits.drawChapter, { chapter: wait.chapter });
  if (wait.kind === "sound")
    return wait.chapter === 0 ? waits.soundTitleCard : fill(waits.soundChapter, { chapter: wait.chapter });
  return fill(waits.narration, { count: count(wait, waits.sentences) });
}

/** The state of video second `at` in words, for the tooltip of the seek bar: "Ready" in a ready
 * part, what the build makes in the part that it makes now, else "Not made yet". */
export function placeState(moment: Pick<Moment, "ready" | "making">, at: number, strings: UiStrings): string {
  if (readyEnd(moment.ready, at) > at) return strings.place.ready;
  const { making } = moment;
  if (making && making.start <= at && at < making.end) return waitText(making.wait, strings);
  return strings.place.notMadeYet;
}

/** True when the caption block `b` is the block `old`: the same times, lines and words. */
const sameBlock = (b: PlayedCaption, old: PlayedCaption | undefined | null): boolean =>
  b.start.sample === old?.start.sample &&
  b.end.sample === old.end.sample &&
  b.lines.join("\n") === old.lines.join("\n") &&
  b.words.length === old.words.length &&
  b.words.every((w, j) => w.text === old.words[j]?.text && w.start?.sample === old.words[j].start?.sample);

/** True when `chapter` is `old`: the same title, start, blocks and times. */
const sameChapter = (chapter: Transcribed, old: Transcribed | undefined | null): boolean =>
  chapter.title === old?.title &&
  chapter.start === old.start &&
  chapter.timed === old.timed &&
  chapter.blocks.length === old.blocks.length &&
  chapter.blocks.every((b, j) => sameBlock(b, old.blocks[j]));

/** The kind of the input of `event`: a pen is a mouse. */
const isTouch = (event: PointerEvent): boolean => event.pointerType === "touch";

/** The label of the seek bar for video second `at`: its time, the title of its chapter and its
 * state in words ("2:14 · The bundle · Ready"). */
export function placeLabel(
  moment: Pick<Moment, "ready" | "making">,
  chapters: readonly TimelineChapter[],
  at: number,
  strings: UiStrings,
): string {
  const chapter = chapters[chapterAt(chapters, at)]?.title;
  return [clock(at), chapter, placeState(moment, at, strings)].filter((word) => word != null).join(" · ");
}

/** A part of the video as text, in seconds: "start-end". */
const span = ({ start, end }: Span): string => `${start.toFixed(3)}-${end.toFixed(3)}`;

/** The text of the seek slider for a screen reader: the position, the length, and how far the
 * ready sound goes from the position. */
export function seekText(now: number, duration: number, ready: number, strings: UiStrings): string {
  const state = ready > now ? fill(strings.place.readyTo, { clock: clock(ready) }) : strings.place.notReady;
  return fill(strings.place.seek, { now: clock(now), duration: clock(duration), state });
}

export class Page implements View {
  readonly main: HTMLElement;
  readonly box: HTMLElement;
  readonly stage: HTMLElement;
  readonly playButton: HTMLButtonElement;
  readonly seekBar: HTMLInputElement;
  /** The played part of the seek bar, and its head: the position that shows. */
  readonly played: HTMLElement;
  readonly head: HTMLElement;
  /** The ready parts on the seek bar, the part that the build makes now, and the tooltip of the
   * place under the pointer (#1025). */
  readonly ready: HTMLElement;
  readonly making: HTMLElement;
  readonly tip: HTMLElement;
  readonly ticks: HTMLElement;
  readonly time: HTMLElement;
  readonly mute: HTMLButtonElement;
  /** The text of the caption for a screen reader: visually hidden, as the render worker draws
   * the caption on the canvas (the engine's commands, as the export draws it). */
  readonly captionText: HTMLElement;
  /** The loading indicator on the stage: a status line, empty when nothing loads, the "Cancel" of
   * the load of a voice, and the "Use aula-voice" of a slow voice. */
  readonly waits: HTMLElement;
  readonly busy: HTMLElement;
  readonly voiceCancel: HTMLButtonElement;
  readonly voiceSlow: HTMLButtonElement;
  readonly volume: HTMLInputElement;
  readonly fullscreen: HTMLButtonElement;
  /** The comment button: it shows only on aula-cloud (`takesComment`), for a video with a paragraph. */
  readonly comment: HTMLButtonElement;
  /** The settings button (a cog) and its menu (#987): a main panel with a row for each setting and
   * its value. The Narrator row opens the dialog of the voices: the player's setting of the voice
   * (#934). The Captions row opens its submenu in the same menu: it shows or hides the captions,
   * and sets their size. */
  readonly settings: HTMLButtonElement;
  /** The center play button of touch. */
  readonly centerPlay: HTMLButtonElement;
  /** What the side column shows (src/pages/side.tsx). */
  readonly side: Store<SideState>;
  /** The chapters of the video, for the label of the seek bar. */
  private timeline: readonly TimelineChapter[] = [];
  /** The chapter at the position on the last frame. */
  private current = -1;
  /** True while a finger is down on the seek bar. */
  private touching = false;
  /** The player of the controls (`wire` sets it). */
  private player: Player | null | undefined = null;
  /** The text of the label of the seek bar, and its width: the page measures it only when the
   * text changes. */
  private tipWidth = { text: "", width: 0 };
  /** The UI state of the controls (src/ui/, #1049): the settings menu, the captions, the sound,
   * the voice setting and its dialog, the toast, and the tab of the side column. Its store is the one copy of the state. */
  readonly ui: Ui;
  /** The voice that speaks the video, in the Info dialog (pages/dialogs.tsx):
   * null before its first build. */
  readonly voiceInUse = createStore<string | null | undefined>(null);
  /** The chapters of the transcript, with their caption blocks. */
  private transcribed: readonly Transcribed[] = [];
  /** The paragraphs that the side column shows now (#1283): a call with the same ones shows
   * nothing again. */
  private shownParagraphs: readonly string[][] = [];
  /** The index of the first caption block of each chapter of the transcript, in all its blocks. */
  private starts: number[] = [];
  /** The block at the position on the last frame (its index in all the blocks), or -1, and its
   * word at the position, or -1. */
  private block = -1;
  private word = -1;
  /** The latest caption from the player; shown when captions are on. */
  private captionNow: CaptionPlace | null | undefined = null;
  /** The caption that the render worker draws now: the key of its message. */
  private drawnCaption = "";
  /** The writes of the DOM that change something: on each animation frame the page writes the DOM
   * only through it. */
  private readonly writes = new Writes();
  /** The width of the seek bar, in CSS pixels and in device pixels, and the width of its head. */
  private track = { width: 0, pixels: 0, head: 12 };
  /** The share of the seek bar that shows as played, from 0 to 1. */
  private share = 0;
  /** The ready parts and the length that the seek bar shows. */
  private readyShown: { parts: readonly Span[]; duration: number } | null | undefined = null;
  /** The video second under the pointer on the seek bar, or null: the tooltip shows it. */
  private hover: number | null | undefined = null;
  /** The moment of the last frame: the tooltip reads it. */
  private moment: Moment | null | undefined = null;
  /** The position and the playback state of the last frame, and the time text that shows. */
  private last = { now: 0, playback: "", time: "" };
  /** The canvas of the pictures, which the render worker paints. */
  readonly canvas: HTMLCanvasElement;
  /** The render worker, once the canvas is its own. */
  private renderer: RenderLike | null | undefined = null;
  /** The id of the last scene given to the render worker. */
  private scenes = 0;
  /** The loaded chapters, and the id of the scene of each. */
  private loaded = new Map<number, number>();
  /** The textures that the render worker made for each loaded chapter, the ones it made again
   * too. */
  private textures = new Map<number, number>();
  /** The chapter and the second shown last. */
  private shown: number | null | undefined = null;
  private seconds = -1;
  private camera = -1;

  /** The clip of the `embed` item that shows now. */
  private clip: ShownClip | null | undefined = null;
  /** The URL of the clip file at a path, null when there is no such file, or the read's Left
   * (`clipUrls` sets it). */
  private clipUrl: (path: string) => Promise<Either<unknown, string | null | undefined>> = () =>
    Promise.resolve({ _tag: "Right", right: null });
  /** The output volume of the page, from 0 to 1. */
  private level = 1;
  /** Sets the output volume of the sound (`wire` sets it). */
  private output: (value: number) => void = () => undefined;
  /** Called on a chapter click with its start. */
  onChapter: (start: number) => void = () => undefined;
  /** Called when the page has something to show in place of the loading splash: a picture on the
   * stage, an error or a failed build. */
  onSettled: () => void = () => undefined;
  /** Called when the page shows an error of the video or of a clip (`fail`). */
  onFail: () => void = () => undefined;
  /** Called on a click of the comment button. Null: the page has no such button. */
  private onComment: (() => void) | null | undefined = null;
  /** Called with the name of the video that the viewer clicks in the list. The app chooses it
   * (`pick`). */
  onViewerChoice: (name: string) => void = () => undefined;

  /** The React part of the page: null until it shows. */
  private react: ReactPart | null | undefined = null;
  /** The item of the menu that gets the focus when React shows the menu. */
  private unfocused: ItemId | null | undefined = null;
  readonly document: Document;
  /** The strings of the player in the language of its repository (#1459), resolved by the app from
   * the page's hosts; English for a page made without one (the tests). */
  readonly strings: UiStrings;

  /** Gives `event` to the UI, and shows the caption line of its new state. */
  send(event: UiEvent): void {
    this.ui.send(event);
    this.paintCaption();
  }

  /** Writes `change` into what the side column shows. */
  private publish(change: Partial<SideState>): void {
    this.side.setState((side) => ({ ...side, ...change }));
  }

  /** Shows the view `view` of the URL: the player shows in its own view only. While it is hidden,
   * the render worker gets no frame and no size (`show`, `startRenderer`); when it shows again, it
   * draws the frame of the clock at once, at the size of the stage. */
  showView(view: PageView): void {
    const hidden = view !== "video";
    if (this.box.hidden && !hidden) this.shown = -1;
    this.box.hidden = hidden;
    this.main.dataset["view"] = view;
  }

  /** Plays from `seconds`: a click on a chapter, a block or a word of the side column. */
  seek(seconds: number): void {
    this.onChapter(seconds);
  }

  /** The shell of the page: this island, and what the app gives in `app`. */
  shell(app: Pick<Shell, "slides" | "splash" | "stills">): Shell {
    return {
      mounts: { main: this.main, player: this.box, dialogs: find(this.box, ".dialogs", HTMLElement) },
      strings: this.strings,
      side: this.side,
      ui: {
        state: this.ui.store,
        send: (event) => {
          this.send(event);
        },
      },
      playback: {
        choose: (name) => {
          this.onViewerChoice(name);
        },
        seek: (seconds) => {
          this.seek(seconds);
        },
      },
      stills: app.stills,
      slides: app.slides,
      splash: app.splash,
      build: { voice: this.voiceInUse },
    };
  }

  /** React shows its part of the page from now. The menu that the viewer opened before gets its focus. */
  mounted(react: ReactPart): void {
    this.react = react;
    const target = this.unfocused;
    if (target != null && this.ui.state.menu.open) this.focus(target);
  }

  /** Moves the focus to `target`. An item of the menu gets it when React shows the menu (`mounted`). */
  private focus(target: FocusTarget): void {
    this.unfocused = this.react == null && target !== "settings" && target !== "context" ? target : null;
    if (this.unfocused != null) return;
    focusPlayer(this.box, target, () => {
      this.react?.commit();
    });
  }

  /** A key for the open menu before React shows it: the menu takes the key as if its item had the focus, so the key is not
   * lost, and no control of the player takes it. */
  private earlyKey(event: KeyboardEvent): void {
    const { key } = event;
    const at = this.unfocused;
    if (at == null || !this.ui.state.menu.open) return;
    if (key === "Enter" || key === " ") this.send({ type: "menu click", item: at });
    else if (isMenuKey(key)) this.send({ type: "menu key", key, at });
    else return;
    event.stopImmediatePropagation();
    if (key !== "Tab") event.preventDefault();
  }

  /** True when the viewer wants playback now. */
  wantsPlayback(): boolean {
    const { playback } = this.main.dataset;
    return playback === "playing" || playback === "starting";
  }

  /** Names the voice that speaks the video in the Info dialog. */
  playingVoice(voice: string): void {
    if (this.voiceInUse.state !== voice) this.voiceInUse.setState(() => voice);
  }

  /** Names the voice of the build of the video `name`, and shows its theme and its notice. */
  watched(name: string, state: BuildState): void {
    this.playingVoice(state.voice);
    this.send({ type: "video", name, theme: state.theme });
    this.notice(state.theme?.notice);
  }

  constructor(
    document: Document,
    outside: Outside,
    side: Store<SideState>,
    renderer: (() => RenderLike) | undefined | null,
    strings: UiStrings,
    language: NarrationLanguage,
    voices: readonly string[],
    hostNarrator: string | null | undefined,
    page: PlayerPage,
    mode: PageModeSource,
  ) {
    this.strings = strings;
    this.document = document;
    this.side = side;
    this.main = find(document, "main", HTMLElement);
    this.box = find(this.main, ".player", HTMLElement);
    this.stage = find(this.box, ".stage", HTMLElement);
    this.playButton = find(this.box, ".play", HTMLButtonElement);
    this.seekBar = find(this.box, ".seek", HTMLInputElement);
    this.played = find(this.box, ".played", HTMLElement);
    this.head = find(this.box, ".head", HTMLElement);
    this.ready = find(this.box, ".bar .ready", HTMLElement);
    this.making = find(this.box, ".bar .making", HTMLElement);
    this.tip = find(this.box, ".track .tip", HTMLElement);
    this.ticks = find(this.box, ".ticks", HTMLElement);
    this.time = find(this.box, ".time", HTMLElement);
    this.mute = find(this.box, ".mute", HTMLButtonElement);
    this.captionText = find(this.box, ".caption-text", HTMLElement);
    this.waits = find(this.box, ".waits", HTMLElement);
    this.busy = find(this.waits, ".busy", HTMLElement);
    this.voiceCancel = find(this.waits, ".voice-cancel", HTMLButtonElement);
    this.voiceSlow = find(this.waits, ".voice-slow", HTMLButtonElement);
    this.volume = find(this.box, ".volume", HTMLInputElement);
    this.comment = find(this.box, ".comment", HTMLButtonElement);
    this.fullscreen = find(this.box, ".fullscreen", HTMLButtonElement);
    this.settings = find(this.box, ".settings-button", HTMLButtonElement);
    this.centerPlay = find(this.box, ".center-play", HTMLButtonElement);
    const dom = uiDom(this.main);
    const view = document.defaultView;
    const now = (): number => view?.performance.now() ?? 0;
    const edge = browserEdge(document, dom, outside, {
      volume: (value) => {
        this.loudness(value);
      },
      after: (ms, then) => {
        view?.setTimeout(then, ms);
      },
      now,
      toggle: () => {
        this.wired().toggle();
      },
      jump: (seconds) => {
        const player = this.wired();
        player.seek(Math.min(Math.max(player.position() + seconds, 0), Number(this.seekBar.max)));
      },
      focus: (target) => {
        this.focus(target);
      },
    });
    this.ui = createUi(dom, edge, startState(language, voices, page, null, hostNarrator, mode.ofHost));
    // A page with no hover is touch until the first pointer says otherwise. A browser that does
    // not allow full screen (an iPhone) has no full screen button.
    this.send({
      type: "browser",
      touch: view?.matchMedia("(hover: none)").matches ?? false,
      fullscreen: document.fullscreenEnabled,
    });
    // The mode of the browser (Auto of the Appearance setting, #1214) or of the web app of aula-cloud.
    mode.watch((shown) => {
      this.send({ type: "scheme", mode: shown });
    });
    document.addEventListener(
      "keydown",
      (event) => {
        this.earlyKey(event);
      },
      { capture: true },
    );
    listen(
      dom,
      (event) => {
        this.send(event);
      },
      now,
    );
    this.canvas = document.createElement("canvas");
    this.canvas.className = "frame absolute inset-0 size-full";
    this.canvas.hidden = true;
    this.stage.prepend(this.canvas);
    if (renderer) this.startRenderer(renderer());
    new ResizeObserver(([entry]) => {
      const width = entry?.contentRect.width ?? 0;
      const ratio = this.document.defaultView?.devicePixelRatio ?? 1;
      this.track = { width, pixels: Math.round(width * ratio), head: this.head.offsetWidth };
      this.paintBar(this.share);
    }).observe(this.seekBar);
    // The height of the picture: the settings menu is not higher than the picture less the bar.
    // And the caption keeps its CSS size: a resize, full screen or a rotation asks for it again.
    new ResizeObserver(([entry]) => {
      this.writes.style(this.box, "--aula-player-height", `${String(entry?.contentRect.height ?? 0)}px`);
      this.paintCaption();
    }).observe(this.stage);
  }

  /** Gives the canvas to `worker`, and keeps its size in pixels the size of the stage. */
  private startRenderer(worker: RenderLike): void {
    worker.listen((texture, more) => {
      // The textures that the worker made: the web tests wait for them. And whether textures
      // wait to be made (`data-textures-ready` on the canvas, below): after a change of size
      // the worker makes textures again, and paints between them, so a picture of the stage is
      // settled only when none wait and the canvas has the size of the stage.
      if (texture != null && this.loaded.get(texture.index) === texture.id) {
        this.textures.set(texture.index, texture.made);
        this.mark();
      }
      if (more) {
        if (this.canvas.dataset["texturesReady"] != null) delete this.canvas.dataset["texturesReady"];
      } else if (this.canvas.dataset["texturesReady"] == null) {
        this.canvas.dataset["texturesReady"] = "true";
      }
    });
    // The backing size of the canvas: the CSS size of the stage times the device pixel ratio.
    // The worker plans the textures of the pictures for it, and makes them again when it grows.
    const view = this.document.defaultView;
    const size = (): { width: number; height: number } => {
      const ratio = view?.devicePixelRatio ?? 1;
      const { width, height } = this.stage.getBoundingClientRect();
      return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) };
    };
    const offscreen = this.canvas.transferControlToOffscreen();
    worker.post({ kind: "canvas", canvas: offscreen, ...size() });
    // A hidden stage (another view) has no size: the canvas keeps its size and its picture.
    const resize = (): void => {
      if (!this.box.hidden) worker.post({ kind: "size", ...size() });
    };
    new ResizeObserver(resize).observe(this.stage);
    // A change of the device pixel ratio (a zoom of the page, a move to another screen) is a
    // change of the backing size, with no change of the CSS size.
    const watchRatio = (): void => {
      const ratio = view?.devicePixelRatio ?? 1;
      view?.matchMedia(`(resolution: ${String(ratio)}dppx)`).addEventListener(
        "change",
        () => {
          resize();
          watchRatio();
        },
        { once: true },
      );
    };
    watchRatio();
    this.renderer = worker;
    // The worker draws the caption from its first message.
    this.drawnCaption = "";
  }

  /** Marks the canvas with the loaded chapters and the id of each scene ("0:1 1:4"), and the
   * textures that the worker made for each one ("1:5"): the canvas shows the chapter of its `data-index`. The web
   * tests read these marks, and `data-textures-ready` (in `startRenderer`): no texture waits to be made. */
  private mark(): void {
    this.canvas.dataset["scenes"] = [...this.loaded].map(([index, id]) => `${String(index)}:${String(id)}`).join(" ");
    this.canvas.dataset["textures"] = [...this.textures]
      .filter(([index]) => this.loaded.has(index))
      .map(([index, ready]) => `${String(index)}:${String(ready)}`)
      .join(" ");
  }

  /** Posts `message` to the render worker, if there is one. */
  private post(message: ToRender): void {
    this.renderer?.post(message);
  }

  add(
    index: number,
    { scene, width, height }: Pick<BuiltChapter, "scene" | "width" | "height">,
    captions: ShapedCaptions,
  ): void {
    const id = ++this.scenes;
    // The picture takes the aspect ratio of the scene.
    this.writes.style(this.main, "--aula-ratio", `${String(width)} / ${String(height)}`);
    // The bytes leave the page now, on the scene port; the `add` task may wait for the worker.
    this.renderer?.scene({ id, scene: copyScene(scene) });
    this.post({ kind: "add", index, id, captions });
    this.loaded.set(index, id);
    this.textures.delete(index);
    this.mark();
    if (this.shown === index) this.seconds = -1;
  }

  remove(index: number): void {
    if (!this.loaded.delete(index)) return;
    this.textures.delete(index);
    this.mark();
    this.post({ kind: "remove", index });
    if (this.shown === index) this.shown = null;
  }

  show(index: number | null | undefined, seconds: number, camera: number): void {
    if (this.box.hidden) return;
    const shown = index != null && this.loaded.has(index) ? index : null;
    // The render worker finds the frame of the scene at the second, and the frame of the camera
    // at its second (#1247): the camera is drawn as at 1×.
    const at = shown == null ? 0 : seconds;
    const view = shown == null ? 0 : camera;
    if (shown !== this.shown) {
      this.canvas.hidden = shown == null;
      if (shown == null) delete this.canvas.dataset["index"];
      else this.canvas.dataset["index"] = String(shown);
    }
    if (shown !== this.shown || at !== this.seconds || view !== this.camera) {
      this.post({ kind: "show", index: shown, seconds: at, camera: view });
      this.shown = shown;
      this.seconds = at;
      this.camera = view;
    }
    if (shown != null) this.onSettled();
  }

  /** Gives the page the URLs of the clip files of the repository. */
  clipUrls(url: (path: string) => Promise<Either<unknown, string | null | undefined>>): void {
    this.clipUrl = url;
  }

  /** The notice of the video that the build loaded (`BuildState.theme.notice`, null for none):
   * the side column shows it. The clips of the video always stop above the reserved notice band. */
  notice(text: string | null | undefined): void {
    if (text !== this.side.state.notice) this.publish({ notice: text });
  }

  /** Shows the failure `reason` of the clip `clip`, once: the error the page shows for a build
   * failure (`fail`), naming the clip file. Later failures of the same clip — its `error` event and
   * its rejected `play()` can both report one undecodable file — show nothing again, and `embed`
   * asks `play()` no more for a clip that has failed. */
  private failClip(clip: ShownClip, reason: string): void {
    if (clip.failed) return;
    clip.failed = true;
    this.fail(fill(this.strings.clip.failed, { path: clip.path, reason }), []);
  }

  embed(clip: Clip | null | undefined): void {
    if (!clip) {
      this.clip?.element.remove();
      this.clip = null;
      return;
    }
    if (this.clip?.key !== clip.key) {
      this.clip?.element.remove();
      const element = this.document.createElement("div");
      element.className = "embed absolute inset-0 z-[1]";
      const media = this.document.createElement(clip.kind === "video" ? "video" : "audio");
      media.preload = "auto";
      media.volume = this.level;
      if (media instanceof HTMLVideoElement) media.playsInline = true;
      const state: ShownClip = { key: clip.key, element, media, path: clip.path, failed: false };
      // A clip the browser cannot load or decode fails here (a missing file never gets a `src`, so
      // it fails in the `clipUrl` handler below instead). Code 1 (`MEDIA_ERR_ABORTED`) is the fetch
      // stopped at our own pause, seek, `src` change or removal — the only author of this element
      // is this page — so it shows nothing; each other code is the clip's defect, shown once.
      media.addEventListener("error", () => {
        if (this.clip !== state) return;
        const failure = media.error;
        if (failure?.code === 1) return;
        const reason =
          failure == null
            ? this.strings.clip.loadFailed
            : failure.message !== ""
              ? failure.message
              : fill(this.strings.clip.browserError, { code: failure.code });
        this.failClip(state, reason);
      });
      const pictures: HTMLElement[] = [];
      if (clip.kind === "video") pictures.push(media);
      else if (clip.image != null) {
        const picture = this.document.createElement("img");
        void this.clipUrl(clip.image).then((found) => {
          if (this.clip !== state) return;
          if (found._tag === "Left") {
            this.failClip(state, errorText(found.left));
            return;
          }
          if (found.right) picture.src = found.right;
        });
        pictures.push(picture);
      }
      for (const picture of pictures) {
        picture.className = "block size-full object-contain";
      }
      if (pictures.length === 0) {
        element.append(...pictures);
      } else {
        // The box of the picture in the stage (in full screen the stage is wider or higher than
        // the picture), less the reserved notice band at its bottom edge: the notice shows under
        // the clip.
        const picture = "min(100cqh, 100cqw / (var(--aula-ratio)))";
        const box = this.document.createElement("div");
        box.style.cssText = `position:absolute;left:calc(50cqw - ${picture} * var(--aula-ratio) / 2);width:calc(${picture} * var(--aula-ratio));top:calc(50cqh - ${picture} / 2);height:calc(${picture} * ${String(1 - NOTICE_BAND / FRAME_HEIGHT)});background:${clip.background}`;
        box.append(...pictures);
        element.classList.add("[container-type:size]");
        element.append(box);
      }
      if (clip.kind === "sound") element.append(media);
      this.stage.append(element);
      this.clip = state;
      // The required clip file: no file at that path is the maker's defect, shown naming the path,
      // never a silent poster. A failed read shows its
      // reason the same way.
      void this.clipUrl(clip.path).then((found) => {
        if (this.clip !== state) return;
        if (found._tag === "Left") {
          this.failClip(state, errorText(found.left));
          return;
        }
        if (!found.right) {
          this.failClip(state, "no file was found at that path");
          return;
        }
        media.src = found.right;
      });
    }
    const state = this.clip;
    const { media } = state;
    if (media.readyState === 0) return;
    // The clip follows the speed of the player (#1151): the browser keeps the pitch of its sound.
    if (media.playbackRate !== clip.speed) media.playbackRate = clip.speed;
    const drift = Math.abs(media.currentTime - clip.offset);
    if (clip.playing) {
      if (media.paused || drift > DRIFT) media.currentTime = clip.offset;
      if (media.paused && !state.failed) {
        // A `play()` interrupted while it loaded rejects with an `AbortError`. The only
        // interruptions this element can take are this page's own pause, seek, `src` change or
        // removal: the page is its sole author and it has no controls for a viewer to drive. The
        // frames ask `play()` again while it is still loading, so one aborted request can reach
        // several frames' handlers; nothing shows for an `AbortError`, and the next playing frame
        // asks again. Each other rejection — an undecodable clip, a refused play — is shown once
        // naming the clip, and `failed` stops the asking.
        void media.play().then(undefined, (error: unknown) => {
          if (errorName(error) === "AbortError") return;
          if (this.clip === state) this.failClip(state, errorText(error));
        });
      }
    } else {
      if (!media.paused) media.pause();
      if (drift > 0.04) media.currentTime = clip.offset;
    }
  }

  clear(): void {
    this.clip = null;
    this.post({ kind: "clear" });
    this.loaded.clear();
    this.mark();
    this.shown = null;
    this.seconds = -1;
    this.canvas.hidden = true;
    delete this.canvas.dataset["index"];
    this.captionNow = null;
    this.stage.replaceChildren(this.canvas, this.captionText, this.waits);
    this.paintCaption();
    this.indicate(null);
    this.timeline = [];
    this.current = -1;
    this.transcript([]);
    this.ticks.replaceChildren();
    this.readyShown = null;
    this.moment = null;
    this.paintReady(null);
    this.paintTip();
    this.publish({ chapters: [], duration: 0, error: null, paragraphs: [], markdown: "" });
    this.shownParagraphs = [];
  }

  /** The chapters, and their gaps on the seek bar: each chapter is a segment of the bar. The side
   * column has a row for each (src/pages/side.tsx). While the build runs, the starts and the
   * lengths change: React keeps the element of each row, so the focus on a row stays. */
  chapters(chapters: readonly TimelineChapter[], duration: number): void {
    this.timeline = chapters;
    this.publish({ chapters, duration });
    const marks = chapters.slice(1).map((chapter) => {
      const mark = this.document.createElement("span");
      mark.className = "absolute top-0 -ml-px h-full w-[3px] bg-bar";
      mark.style.left = `${String((100 * chapter.start) / duration)}%`;
      return mark;
    });
    this.ticks.replaceChildren(...marks);
  }

  /** The text of the transcript: the caption blocks of each chapter, with their times (a chapter
   * that is not drawn has none, #1252). The side column shows it (src/pages/side.tsx). A transcript
   * that does not change is not shown again: React keeps the elements of a chapter whose text does
   * not change, so the focus in it stays (#1231). */
  transcript(chapters: readonly Transcribed[]): void {
    const same =
      chapters.length === this.transcribed.length &&
      chapters.every((chapter, i) => sameChapter(chapter, this.transcribed[i]));
    if (same) return;
    this.transcribed = chapters;
    let at = 0;
    this.starts = chapters.map((chapter) => {
      const start = at;
      at += chapter.blocks.length;
      return start;
    });
    // The block indexes change: the next frame marks the current block again.
    this.block = -1;
    this.word = -1;
    this.publish({ transcript: chapters, current: { chapter: this.current, block: -1, word: -1 } });
  }

  /** The text of each paragraph of each chapter (#1283) and the text of the video as Markdown:
   * the article of the chosen video reads them from the side state, as the transcript panel reads
   * `transcript`. The same text again publishes nothing. */
  article(paragraphs: readonly string[][], markdown: string): void {
    const same =
      markdown === this.side.state.markdown &&
      paragraphs.length === this.shownParagraphs.length &&
      paragraphs.every(
        (chapter, i) =>
          chapter.length === this.shownParagraphs[i]?.length &&
          chapter.every((text, j) => text === this.shownParagraphs[i]?.[j]),
      );
    if (same) return;
    this.shownParagraphs = paragraphs;
    this.publish({ paragraphs, markdown });
    this.paintComment();
  }

  /** Shows the comment button. `commented` is called on each click of it. */
  takesComment(commented: () => void): void {
    this.onComment = commented;
    this.paintComment();
  }

  private paintComment(): void {
    const none = this.shownParagraphs.every((chapter) => chapter.length === 0);
    this.writes.hidden(this.comment, this.onComment == null || none);
  }

  /** Marks the caption block `at` (the block that the captions show) as the current one, and its
   * word there (#1198). The transcript scrolls to a new block. */
  private paintBlock(at: CaptionPlace | null | undefined): void {
    const start = at == null ? null : this.starts[at.chapter];
    const index = at == null || start == null ? -1 : start + at.block;
    const word = index < 0 ? -1 : (at?.word ?? -1);
    if (index === this.block && word === this.word) return;
    this.block = index;
    this.word = word;
    this.publish({ current: { chapter: this.current, block: index, word } });
  }

  /** Keeps the engine's catalog (`SiteList.catalog`): the names and the groups of the voices. */
  catalog(catalog: NarrationCatalog): void {
    this.send({ type: "catalog", catalog });
  }

  /** The default voice of the catalog, or null before the page reads it and when the video does not
   * offer that voice. */
  defaultVoice(): string | null | undefined {
    const { state } = this.ui;
    if (state.catalog == null) return null;
    const voice = defaultVoice(state);
    return state.voices.includes(voice) ? voice : null;
  }

  /** The share of the seek bar under `x` (a client coordinate), from 0 to 1, or null. */
  private shareAt(x: number): number | null | undefined {
    const box = this.seekBar.getBoundingClientRect();
    return box.width > 0 ? Math.min(Math.max((x - box.left) / box.width, 0), 1) : null;
  }

  /** The player of the controls. */
  private wired(): Player {
    if (!this.player) throw new Error("the controls are not wired to a player");
    return this.player;
  }

  /** Shows `message`, and the text of each diagnostic under it. */
  fail(message: string, diagnostics: readonly ShownDiagnostic[]): void {
    this.publish({ error: { message, diagnostics } });
    this.onSettled();
    this.onFail();
  }

  recover(): void {
    this.publish({ error: null });
  }

  build(state: "running" | "failed" | "done"): void {
    this.writes.attribute(this.main, "data-build", state);
    if (state === "failed") this.onSettled();
  }

  /** Shows the caption of the latest text and the captions of the UI state: the render worker
   * draws it over the frame, as the engine lays it out, and the hidden live region says its text.
   * With the Highlight spoken word setting on (#1198), the word at the position is marked. While
   * the controls show, the caption goes up above the seek bar. */
  private paintCaption(): void {
    const { on, size } = setting(this.ui.state, "captions");
    const at = on ? this.captionNow : null;
    const lines = at == null ? null : this.transcribed[at.chapter]?.blocks[at.block]?.lines;
    this.writes.text(this.captionText, lines?.join("\n") ?? "");
    const mark = at != null && setting(this.ui.state, "captionWords") && at.word >= 0 ? at.word : null;
    const colors = setting(this.ui.state, "captionColors");
    const shown = controlsShown(this.ui.state);
    const index = at?.chapter ?? -1;
    const block = lines == null ? null : at?.block;
    const stage = this.stage.getBoundingClientRect();
    // A hidden stage has no size: the caption waits until it shows.
    if (stage.height <= 0) return;
    const key = JSON.stringify([index, this.loaded.get(index), block, size, colors, mark, shown, stage.height]);
    if (key === this.drawnCaption) return;
    this.drawnCaption = key;
    let lift = 0;
    if (shown && block != null) {
      const seek = this.seekBar.getBoundingClientRect();
      lift = Math.max(0, stage.bottom - seek.top) / stage.height;
    }
    // The worker makes the picture of the block from the shape that came with its scene, at the
    // CSS height of the stage, so the caption has the same CSS size at each size of the player.
    this.post({ kind: "caption", index, block, size, colors, mark, lift, height: stage.height });
  }

  /** The caption of this frame (`captionAt`), or null. */
  caption(at: CaptionPlace | null | undefined): void {
    this.captionNow = at;
    this.paintCaption();
  }

  /** Shows the loading indicator of `moment` (null: none): the step that the player waits for
   * (`waitText`) and the spinner on the chapter that it waits for (where the ready part ends, the
   * chapter that the text names), else on the chapter at the position, or the error of a failed
   * build. The
   * "Cancel" shows while a voice loads, and "Use aula-voice" while the player waits for the speech
   * of a voice that is too slow (`Moment.slow`). The status line says it to a screen reader. The page keeps
   * no flag of its own: each call sets every mark from `moment`, and changes only what is different
   * in the DOM. */
  private indicate(moment: Moment | null | undefined): void {
    const wait = moment?.loading ? moment.wait : null;
    const chapter = wait ? ("chapter" in wait ? wait.chapter : moment?.chapter) : null;
    if (chapter !== this.side.state.busy) this.publish({ busy: chapter });
    const error = moment?.error;
    this.writes.text(this.busy, error ?? (wait ? waitText(wait, this.strings) : ""));
    this.writes.attribute(this.busy, "data-wait", error == null ? wait?.kind : "failed");
    this.writes.hidden(this.voiceCancel, error != null || (wait?.kind !== "voice" && wait?.kind !== "start"));
    const slow = error == null ? moment?.slow : null;
    this.writes.hidden(this.voiceSlow, slow == null);
    if (slow != null) {
      const aula = voiceName(this.ui.state, defaultVoice(this.ui.state));
      this.writes.text(this.voiceSlow, fill(this.strings.slow.use, { name: aula }));
      this.writes.attribute(
        this.voiceSlow,
        "title",
        fill(this.strings.slow.text, { name: voiceName(this.ui.state, slow), aula }),
      );
    }
    // The center buttons hide while the indicator shows.
    this.writes.attribute(this.box, "data-loading", error != null || wait ? "true" : null);
  }

  /** The controls at one animation frame, only from `moment`. While `moment.loading`, the page
   * shows what the player waits for (playback.ts). */
  render(moment: Moment): void {
    const { now, duration, playback } = moment;
    this.indicate(moment);
    this.writes.attribute(this.seekBar, "max", String(duration));
    const time = `${clock(now)} / ${clock(duration)}`;
    // The value of the seek bar is for a screen reader: it changes at most once a second while the
    // video plays (with the time text), and at once on a jump or a change of the playback state.
    const jump = Math.abs(now - this.last.now) > 0.25;
    const { dragging } = this.ui.state.controls;
    if (!dragging && (time !== this.last.time || jump || playback !== this.last.playback || playback !== "playing"))
      this.writes.value(this.seekBar, String(now));
    this.last = { now, playback, time };
    this.writes.attribute(this.seekBar, "aria-valuetext", seekText(now, duration, moment.readyEnd, this.strings));
    if (!dragging && !this.touching) this.paintBar(duration > 0 ? now / duration : 0);
    this.moment = moment;
    this.paintReady(moment);
    this.paintTip();
    this.writes.text(this.time, time);
    this.writes.attribute(this.main, "data-playback", playback);
    // The name of the play button says what a press does, as its icon shows.
    const press =
      playback === "playing" || playback === "starting" ? this.strings.controls.pause : this.strings.controls.play;
    this.writes.attribute(this.playButton, "aria-label", press);
    this.writes.attribute(this.centerPlay, "aria-label", press);
    // The controls can hide while the video plays: the UI state changes only when that changes.
    const playing = playback === "playing" && !moment.waiting && moment.error == null;
    if (playing !== this.ui.state.controls.playing) this.send({ type: "playing", playing });
    this.paintCurrent(moment.chapter);
    this.paintBlock(moment.caption);
    this.caption(moment.caption);
  }

  /** Marks the chapter `index` (the one at the position) as the current one: its panel shows it. */
  private paintCurrent(index: number): void {
    if (index === this.current) return;
    this.current = index;
    this.publish({ current: { chapter: index, block: this.block, word: this.word } });
  }

  /** Shows `share` of the seek bar as played, to the nearest device pixel: the played part and the
   * head move with a transform, and only when they move by a pixel. */
  private paintBar(share: number): void {
    this.share = Math.min(Math.max(share, 0), 1);
    const { width, pixels } = this.track;
    const shown = pixels > 0 ? barStep(this.share, pixels) / pixels : this.share;
    this.writes.style(this.played, "transform", `scaleX(${String(shown)})`);
    // The head stays on the bar, as the thumb of a range input does: its left edge goes from 0 to
    // the width less its own width.
    this.writes.style(this.head, "transform", `translateX(${String(shown * Math.max(0, width - this.track.head))}px)`);
  }

  /** Shows the ready parts of `moment` on the seek bar (only when the list or the length changes),
   * and the part that the build makes now; null: none. The ready parts are one gradient, and the
   * part that is being made a clip of its stripes, so a change needs no layout: the bar changes
   * while the video plays. Each one keeps its parts in seconds in `data-span` ("start-end", the
   * parts apart with a space). */
  private paintReady(moment: Moment | null | undefined): void {
    const ready = moment?.ready ?? [];
    const making = moment?.making;
    const duration = moment?.duration ?? 0;
    const share = (seconds: number): number => (duration > 0 ? (100 * seconds) / duration : 0);
    if (this.readyShown?.parts !== ready || this.readyShown.duration !== duration) {
      this.readyShown = { parts: ready, duration };
      const stops = ready.map(
        (part) =>
          `transparent ${String(share(part.start))}%, var(--aula-ready) ${String(share(part.start))}% ${String(share(part.end))}%, transparent ${String(share(part.end))}%`,
      );
      this.writes.style(
        this.ready,
        "background-image",
        stops.length > 0 ? `linear-gradient(to right, ${stops.join(", ")})` : "none",
      );
      this.writes.attribute(this.ready, "data-span", ready.map((part) => span(part)).join(" "));
    }
    this.writes.attribute(this.making, "data-span", making ? span(making) : null);
    if (making)
      this.writes.style(
        this.making,
        "clip-path",
        `inset(0 ${String(100 - share(making.end))}% 0 ${String(share(making.start))}%)`,
      );
  }

  /** Shows the label of the place under the pointer or the finger on the seek bar
   * (`placeLabel`), above the bar and inside it. Hidden when no pointer is on the bar, or before
   * the video has a length. The page measures the width of the label only when its text changes. */
  private paintTip(): void {
    const moment = this.moment;
    const at = this.hover;
    if (at == null || !moment || moment.duration <= 0) {
      this.writes.hidden(this.tip, true);
      return;
    }
    const text = placeLabel(moment, this.timeline, at * moment.duration, this.strings);
    this.writes.text(this.tip, text);
    this.writes.hidden(this.tip, false);
    if (this.tipWidth.text !== text) this.tipWidth = { text, width: this.tip.offsetWidth };
    const half = this.tipWidth.width / 2;
    const x = Math.min(Math.max(at * this.track.width, half), Math.max(half, this.track.width - half));
    this.writes.style(this.tip, "left", `${String(Math.round(x))}px`);
  }

  /** The pointer is over the share `share` of the seek bar, from 0 to 1, or not on it (null): the
   * label shows that place. */
  hoverAt(share: number | null | undefined): void {
    this.hover = share;
    this.paintTip();
  }

  /** Shows the loading state of the list of videos while it loads. */
  listing(loading: boolean): void {
    if (!loading) return;
    this.publish({ listing: null });
  }

  /** What the site lists (null: it failed): the pages of the list show it, and a click on a video there
   * calls `onViewerChoice` with its name (`choose`). */
  videos(listing: Listing | null | undefined): void {
    this.publish({ listing: listing ?? { root: "playlist", title: "", description: null, playlists: [] } });
  }

  /** Shows the video `name` as the chosen one: the controls work, and the title block names it. */
  pick(name: string): void {
    this.publish({ chosen: name });
    this.playButton.disabled = false;
    this.seekBar.disabled = false;
    if (!this.ui.state.chosen) this.send({ type: "chosen" });
  }

  /** Sets the output volume of the sound and of the clip that shows. */
  private loudness(value: number): void {
    this.level = value;
    this.output(value);
    if (this.clip) this.clip.media.volume = value;
  }

  /** Connects the controls to `player`. `output` sets the output volume of the sound: it gets the volume
   * that the page has now. */
  wire(player: Player, output: (level: number) => void): void {
    this.player = player;
    this.output = output;
    output(this.level);
    this.onChapter = (start) => {
      player.chapter(start);
    };
    this.playButton.addEventListener("click", () => {
      player.toggle();
    });
    this.comment.addEventListener("click", () => {
      this.onComment?.();
    });
    // The bar follows the viewer's drag or key, before the player seeks.
    this.seekBar.addEventListener("input", () => {
      const max = Number(this.seekBar.max);
      this.paintBar(max > 0 ? Number(this.seekBar.value) / max : 0);
    });
    this.seekBar.addEventListener("change", () => {
      player.seek(Number(this.seekBar.value));
    });
    // A mouse over the player: the label of the seek bar follows it over the bar. The page reads
    // the place of the mouse itself, so the label shows from the first move over hidden controls.
    this.box.addEventListener("pointermove", (event) => {
      if (isTouch(event)) return;
      const bar = this.seekBar.getBoundingClientRect();
      this.hoverAt(event.clientY >= bar.top && event.clientY <= bar.bottom ? this.shareAt(event.clientX) : null);
    });
    this.box.addEventListener("pointerleave", (event) => {
      if (!isTouch(event)) this.hoverAt(null);
    });
    // A finger on the seek bar: the label follows it while it is down, and the page seeks when it
    // goes up. The slider of the browser does not move under a finger.
    this.seekBar.addEventListener("pointerdown", (event) => {
      if (!isTouch(event)) return;
      this.touching = true;
      this.hoverAt(this.shareAt(event.clientX));
      this.paintBar(this.hover ?? 0);
    });
    this.seekBar.addEventListener("pointermove", (event) => {
      if (!this.touching) return;
      this.hoverAt(this.shareAt(event.clientX));
      this.paintBar(this.hover ?? 0);
    });
    this.seekBar.addEventListener("pointerup", (event) => {
      if (!this.touching) return;
      this.touching = false;
      const at = this.shareAt(event.clientX) ?? 0;
      this.hoverAt(null);
      player.seek(at * Number(this.seekBar.max));
    });
    this.seekBar.addEventListener("pointercancel", () => {
      this.touching = false;
      this.hoverAt(null);
    });
    this.seekBar.addEventListener(
      "touchstart",
      (event) => {
        event.preventDefault();
      },
      { passive: false },
    );
    this.loudness(level(this.ui.state));
  }
}
