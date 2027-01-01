// The player island (#1039, #1281): the player's controls and pictures. markup.ts
// holds its markup, with its Tailwind classes. The UI state
// (src/ui/) shows or hides the controls over the picture. React renders the rest of the page
// (src/pages/): the island keeps what the side column shows (the list of the
// videos, the chosen one, the errors, the chapters, the transcript and the place in them) in the
// store `side`; the side column reads the UI state from its one store (`ui.store`). The island never starts again: a move to
// another video or view keeps it, and another view than the player hides it.
//
// The pictures are on one canvas on the stage, which the paint worker (src/render/) controls: the
// page gives it the scene of each chapter and, on each animation frame, the frame to show. The
// worker samples and paints it off the page's thread.

import type { Store } from "@tanstack/store";

import { type Behind, type CaptionBlock, fault, FRAME_HEIGHT, type Listing, NOTICE_BAND } from "aula-engine";
import type { Either } from "aula-contract/either";
import type { ListedVideo, VideoPlaylist, Writing, NarrationLanguage } from "aula-contract";
import { clockOf } from "aula-ui/clock";
import { readyEnd, type Span } from "./ready.ts";
import {
  hasPicture,
  type LoadedChapter,
  type PlayedClip,
  type TimelineChapter,
  type VideoState,
} from "./saved/state.ts";
import { fill } from "aula-ui/ui-catalog";
import type { UiStrings } from "./ui-catalog/index.ts";
import type { PlayerPage } from "./capabilities.ts";
import type { RenderLike } from "./render/client.ts";
import { type ShapedCaptions, THUMBNAIL, type ToCaption } from "./render/protocol.ts";
import type { WaitReason } from "./playback.ts";
import type { CaptionPlace, Clip, Moment, Player, Transcribed, View } from "./player.ts";
import { watchRatio } from "./device-size.ts";
import { type Auto, autoResolution } from "./render/resolution.ts";
import type { Resolution } from "./settings.ts";
import { barStep, chapterAt } from "./timeline.ts";
import type { PageModeSource } from "./page-mode.ts";
import type { ReactPart, SideState, Shell } from "./shell.ts";
import type { PageView } from "./project-state.ts";

import { Writes } from "./writes.ts";
import { browserEdge, type Outside } from "./ui/edge.ts";
import { find, listen, uiDom } from "./ui/render.ts";
import {
  controlsShown,
  type FocusTarget,
  isMenuKey,
  type ItemId,
  level,
  setting,
  startState,
  type UiEvent,
} from "./ui/state.ts";
import { createUi, type Ui } from "./ui/ui.ts";

/** Focuses `element`, the element of the focus target `target`; none is an error. */
function focusOn(element: HTMLElement | null | undefined, target: FocusTarget): void {
  if (element == null) throw new Error(`the page has no element for the focus target ${target}`);
  element.focus();
}

/** Moves the focus in the player box `player` to `target` (#1554): the settings button, an item
 * of the menu, the next video of the end screen, or the first item of the context menu. The UI state asks for it right after it sets the
 * new state, in the event that changed it: `commit` commits React's render of that state first, so
 * the element is in the DOM. */
function focusPlayer(player: HTMLElement, target: FocusTarget, commit: () => void): void {
  commit();
  if (target === "settings") focusOn(player.querySelector<HTMLElement>(".settings-button"), target);
  else if (target === "next") focusOn(player.querySelector<HTMLElement>(".end-screen a"), target);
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

/** A clip of a loaded chapter, and whether its failure has been shown. */
interface ShownClip {
  element: HTMLElement;
  media: HTMLMediaElement;
  /** It has a picture, not only sound. */
  picture: boolean;
  path: string;
  failed: boolean;
}

/** The text of the loading indicator for `wait`: the step that the player waits for. The slides page uses it for its own
 * indicator (#1324). */
export function waitText(wait: WaitReason, { waits }: UiStrings): string {
  if (wait.kind === "video") return waits.video;
  const { chapter } = wait;
  if (wait.kind === "picture") return chapter === 0 ? waits.pictureIntro : fill(waits.pictureChapter, { chapter });
  return chapter === 0 ? waits.soundIntro : fill(waits.soundChapter, { chapter });
}

/** The state of video second `at` in words, for the tooltip of the seek bar: "Ready" in a ready
 * part, what loads in the part that loads now, else "Not ready yet". */
function placeState(moment: Pick<Moment, "ready" | "making">, at: number, strings: UiStrings): string {
  if (readyEnd(moment.ready, at) > at) return strings.place.ready;
  const { making } = moment;
  if (making && making.start <= at && at < making.end) return waitText(making.wait, strings);
  return strings.place.notReadyYet;
}

/** The name of chapter `index` in the marks of the canvas. */
const sceneName = (index: number): string => (index === THUMBNAIL ? "thumbnail" : String(index));
/** Chapters with the number of the scene of each ("0:1 1:4"). */
const sceneNames = (chapters: readonly (readonly [number, number])[]): string =>
  chapters.map(([index, id]) => `${sceneName(index)}:${String(id)}`).join(" ");

/** True when the caption block `b` is the block `old`: the same times, lines and words. */
const sameBlock = (b: CaptionBlock, old: CaptionBlock | undefined | null): boolean =>
  b.start.sample === old?.start.sample &&
  b.end.sample === old.end.sample &&
  b.lines.join("\n") === old.lines.join("\n") &&
  b.words.length === old.words.length &&
  b.words.every((w, j) => w.text === old.words[j]?.text && w.start?.sample === old.words[j].start?.sample);

/** True when `chapter` is `old`: the same title, start, blocks and times. */
const sameChapter = (chapter: Transcribed, old: Transcribed | undefined | null): boolean =>
  chapter.title === old?.title &&
  chapter.start === old.start &&
  chapter.blocks.length === old.blocks.length &&
  chapter.blocks.every((b, j) => sameBlock(b, old.blocks[j]));

/** The kind of the input of `event`: a pen is a mouse. */
const isTouch = (event: PointerEvent): boolean => event.pointerType === "touch";

/** The label of the seek bar for video second `at`: its time, the title of its chapter and its
 * state in words ("2:14 · The bundle · Ready"). */
function placeLabel(
  moment: Pick<Moment, "ready" | "making">,
  chapters: readonly TimelineChapter[],
  at: number,
  strings: UiStrings,
): string {
  const chapter = chapters[chapterAt(chapters, at)]?.title;
  return [clockOf(at), chapter, placeState(moment, at, strings)].filter((word) => word != null).join(" · ");
}

/** A part of the video as text, in seconds: "start-end". */
const span = ({ start, end }: Span): string => `${start.toFixed(3)}-${end.toFixed(3)}`;

/** The text of the seek slider for a screen reader: the position, the length, and how far the
 * ready sound goes from the position. */
function seekText(now: number, duration: number, ready: number, strings: UiStrings): string {
  const state = ready > now ? fill(strings.place.readyTo, { clock: clockOf(ready) }) : strings.place.notReady;
  return fill(strings.place.seek, { now: clockOf(now), duration: clockOf(duration), state });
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
  /** The ready parts on the seek bar, the part that loads now, and the tooltip of the
   * place under the pointer (#1025). */
  readonly ready: HTMLElement;
  readonly making: HTMLElement;
  readonly tip: HTMLElement;
  readonly ticks: HTMLElement;
  readonly time: HTMLElement;
  readonly mute: HTMLButtonElement;
  /** The text of the caption for a screen reader: visually hidden, as the paint worker draws
   * the caption on the canvas (the engine's commands, as the export draws it). */
  readonly captionText: HTMLElement;
  /** The loading indicator on the stage: a status line, empty when nothing loads. */
  readonly waits: HTMLElement;
  readonly busy: HTMLElement;
  readonly volume: HTMLInputElement;
  readonly fullscreen: HTMLButtonElement;
  /** The write button, **New issue** or **Comment**: it shows only on aula-cloud (`takes`), for a video with a
   * paragraph. */
  readonly writeButton: HTMLButtonElement;
  /** The settings button (a cog) and its menu (#987): a main panel with a row for each setting and
   * its value. The Narrator row opens the dialog of the voices (#934). The Captions row opens its submenu in the same menu: it shows or hides the captions,
   * and sets their size. */
  readonly settings: HTMLButtonElement;
  /** The play button in the middle of the picture: the large one, then the one of touch. */
  readonly centerPlay: HTMLButtonElement;
  /** What the side column shows (src/pages/side.tsx). */
  readonly side: Store<SideState>;
  /** The chapters of the video, for the label of the seek bar. */
  private timeline: readonly TimelineChapter[] = [];
  /** The chapter at the position on the last frame. */
  private current = -1;
  /** True while a finger or the button of the mouse is down on the seek bar. */
  private pressed = false;
  /** The player of the controls (`wire` sets it). */
  private player: Player | null | undefined = null;
  /** The text of the label of the seek bar, and its width: the page measures it only when the
   * text changes. */
  private tipWidth = { text: "", width: 0 };
  /** The UI state of the controls (src/ui/, #1049): the settings menu, the captions, the sound,
   * the voice setting and its dialog, the toast, and the tab of the side column. Its store is the one copy of the state. */
  readonly ui: Ui;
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
  /** The caption that the page asked for last, and the number of these questions: only the newest answer shows. */
  private askedCaption = "";
  private captions = 0;
  /** The place of the caption, in CSS pixels: the top of its picture on the stage, and how far it goes up above the seek
   * bar, with what that was measured for. */
  private captionTop = 0;
  private lift = 0;
  private lifted = "";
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
  /** The canvas of the pictures, which the paint worker paints. */
  readonly canvas: HTMLCanvasElement;
  /** The canvas of the caption, over the picture: its picture comes from the paint worker. */
  readonly captionCanvas: HTMLCanvasElement;
  /** The share of the width and of the height of the stage that the picture has now. */
  private pictureShare: Resolution = 1;
  /** Auto of the Resolution setting, for this video and this size of the stage: null while the viewer has a number. */
  private auto: Auto | null | undefined = null;
  /** The size of the stage that the paint worker has, in pixels. */
  private stageSize = { width: 0, height: 0 };
  /** The time of the last animation frame. */
  private frameTime = 0;
  /** Files load, or the sound is made. */
  private works = false;
  /** The paint worker, once the canvas is its own. */
  private renderer: RenderLike | null | undefined = null;
  /** The loaded chapters, and the number of the scene of each. */
  private loaded = new Map<number, number>();
  /** The numbers of the scenes that are prepared, and what gets each of them (`onPrepared`). */
  private prepared = new Set<number>();
  private preparedListener: (scene: number) => void = () => undefined;
  /** The number of sizes that the page gave to the paint worker. */
  private sizes = 0;
  /** The chapter and the second shown last. */
  private shown: number | null | undefined = null;
  private seconds = -1;
  private ambientSeconds = -1;
  private behind: Behind = "world";

  /** The clip whose picture is below the canvas. It stays there after its end, until the next clip or until no chapter
   * shows: the next picture of the canvas covers it. */
  private below: ShownClip | null | undefined = null;
  /** The clip of the `embed` item that plays now. */
  private clip: ShownClip | null | undefined = null;
  /** The clips of each loaded chapter, in order. */
  private clips = new Map<number, ShownClip[]>();
  /** The URL of the saved file of a clip, or the read's Left (`clipUrls` sets it). */
  private clipUrl: (name: string) => Promise<Either<unknown, string>> = () =>
    fault("the page has no clips", "report it");
  /** The output volume of the page, from 0 to 1. */
  private level = 1;
  /** Sets the output volume of the sound (`wire` sets it). */
  private output: (value: number) => void = () => undefined;
  /** Called on a chapter click with its start. */
  onChapter: (start: number) => void = () => undefined;
  /** Called when the page has something to show in place of the loading splash: a picture on the
   * stage, or an error. */
  onSettled: () => void = () => undefined;
  /** Called when the page shows an error of a clip (`fail`). */
  onFail: () => void = () => undefined;
  /** Called on a click of the write button. Null: the page has no such button. */
  private onWrite: (() => void) | null | undefined = null;
  /** Called with the name of the video that the viewer clicks, or that the countdown opens. The app chooses it
   * (`pick`). */
  onViewerChoice: (name: string) => void = () => undefined;

  /** The React part of the page: null until it shows. */
  private react: ReactPart | null | undefined = null;
  /** The item of the menu that gets the focus when React shows the menu. */
  private unfocused: ItemId | null | undefined = null;
  readonly document: Document;
  /** The strings of the player in the language of its project (#1459), resolved by the app from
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

  /** Shows the playlist `playlist` of the video, and what comes after the video. */
  playlist({ title, videos, after }: VideoPlaylist<ListedVideo>): void {
    this.publish({ playlist: { title, videos }, after });
    this.send({ type: "next", name: after.type === "end" ? null : after.next.localId, known: true });
  }

  /** The video `localId` of the playlist that shows, or the next one. */
  listed(localId: string): ListedVideo | null | undefined {
    const { playlist, after } = this.side.state;
    const next = after == null || after.type === "end" ? [] : [after.next];
    return [...(playlist?.videos ?? []), ...next].find((one) => one.localId === localId);
  }

  /** A video opens. The page gets what plays the video `localId` first. Null: the page has it. */
  opening(localId: string | null | undefined): void {
    this.publish({ opening: localId });
    this.send({ type: "opens" });
  }

  /** The web app did not say yet what it knows of the video `localId`, which the player shows now. The playlist stays when it
   * has the video. */
  unknown(localId: string): void {
    const { playlist } = this.side.state;
    const stays = playlist?.videos.some((one) => one.localId === localId) === true;
    this.publish({ after: null, ...(stays ? {} : { playlist: null }) });
    this.send({ type: "next", name: null, known: false });
    this.onWrite = null;
    this.paintWrite();
  }

  /** Shows the view `view` of the URL: the player shows in its own view only. While it is hidden,
   * the paint worker gets no frame and no size (`show`, `startRenderer`); when it shows again, it
   * draws the frame of the clock at once, at the size of the stage. */
  showView(view: PageView): void {
    const hidden = view !== "video";
    if (this.box.hidden && !hidden) this.seconds = -1;
    this.box.hidden = hidden;
    this.main.dataset["view"] = view;
    this.send({ type: "player view", shows: !hidden });
  }

  /** The video is at its end, or it left it. */
  ended(ended: boolean): void {
    this.send({ type: "ended", ended });
  }

  /** Plays from `seconds`: a click on a chapter, a block or a word of the side column. */
  seek(seconds: number): void {
    this.onChapter(seconds);
  }

  /** The shell of the page: this island, and what the app gives in `app`. */
  shell(app: Pick<Shell, "slides" | "splash" | "stills" | "picture" | "build">): Shell {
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
      picture: app.picture,
      splash: app.splash,
      build: app.build,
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
    this.unfocused =
      this.react == null && target !== "settings" && target !== "context" && target !== "next" ? target : null;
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

  /** Shows the theme and the notice of the video `name`. */
  watched(name: string, state: VideoState): void {
    this.send({ type: "video", name, theme: state.theme });
    if (state.theme != null) this.writes.attribute(this.captionText, "lang", state.theme.language);
    this.notice(state.theme?.notice);
  }

  constructor(
    document: Document,
    outside: Outside,
    side: Store<SideState>,
    renderer: (() => RenderLike) | undefined | null,
    strings: UiStrings,
    language: NarrationLanguage,
    page: PlayerPage,
    mode: PageModeSource,
    speaks: boolean,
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
    this.captionCanvas = document.createElement("canvas");
    this.captionCanvas.className = "caption absolute top-0 left-0 w-full";
    this.captionCanvas.hidden = true;
    this.waits = find(this.box, ".waits", HTMLElement);
    this.busy = find(this.waits, ".busy", HTMLElement);
    this.volume = find(this.box, ".volume", HTMLInputElement);
    this.writeButton = find(this.box, ".write", HTMLButtonElement);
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
      choose: (name) => {
        this.onViewerChoice(name);
      },
    });
    this.ui = createUi(dom, edge, startState(language, page, mode.ofHost, speaks));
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
    this.stage.prepend(this.canvas, this.captionCanvas);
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

  /** The size of the stage in pixels: its CSS size times the device pixel ratio. */
  private stagePixels(): { width: number; height: number } {
    const ratio = this.document.defaultView?.devicePixelRatio ?? 1;
    const { width, height } = this.stage.getBoundingClientRect();
    return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) };
  }

  /** Tells the paint worker the size of the stage and of the picture, and marks the canvas (`data-textures-ready`, for the
   * web tests) when the bitmaps are there for the last size. */
  private async sized(worker: RenderLike, canvas?: OffscreenCanvas | null | undefined): Promise<void> {
    const { width, height } = this.stagePixels();
    // Auto measures each size of the stage from the start.
    if (width !== this.stageSize.width || height !== this.stageSize.height) this.auto = null;
    this.stageSize = { width, height };
    const mine = ++this.sizes;
    delete this.canvas.dataset["texturesReady"];
    const size = { width, height, share: this.pictureShare };
    await worker.post(canvas == null ? { kind: "size", ...size } : { kind: "canvas", canvas, ...size });
    if (mine === this.sizes) this.canvas.dataset["texturesReady"] = "true";
  }

  /** Gives the picture its size at one animation frame: the size of the Resolution setting while the video plays, and all
   * the pixels of the stage while it does not. */
  private fitPicture({ playback, waiting, chapter }: Moment): void {
    const worker = this.renderer;
    if (worker == null || this.box.hidden) return;
    if (this.ui.state.settings.resolution._tag === "viewer") this.auto = null;
    else {
      this.auto ??= autoResolution(Math.min(this.stageSize.width, this.stageSize.height));
      this.auto.frame({
        time: this.frameTime,
        pictures: worker.pictures(),
        plays: playback === "playing" && !waiting,
        works: this.works || worker.busy(),
        chapter,
      });
    }
    const resolution = this.auto?.share() ?? 1;
    if (this.ui.state.videoValues.resolution !== resolution) this.send({ type: "auto resolution", resolution });
    const share = playback === "playing" ? setting(this.ui.state, "resolution") : 1;
    if (share === this.pictureShare) return;
    this.pictureShare = share;
    void this.sized(worker);
  }

  /** Gives the canvas to `worker`, and keeps its size in pixels a share of the size of the stage. */
  private startRenderer(worker: RenderLike): void {
    const view = this.document.defaultView;
    void this.sized(worker, this.canvas.transferControlToOffscreen());
    // A hidden stage (another view) has no size: the canvas keeps its size and its picture.
    const resize = (): void => {
      if (this.box.hidden) return;
      void this.sized(worker);
      this.paintCaption();
    };
    new ResizeObserver(resize).observe(this.stage);
    // A change of the device pixel ratio (a zoom of the page, a move to another screen) is a
    // change of the backing size, with no change of the CSS size.
    if (view != null) watchRatio(view, resize);
    this.renderer = worker;
    // The page asks this worker for the caption from now.
    this.askedCaption = "";
  }

  /** Marks the canvas with the loaded chapters and the number of each scene ("0:1 1:4"), and the
   * prepared ones of them in the same way: the canvas shows the chapter of its `data-index`. The
   * thumbnail has the name "thumbnail" in place of an index. The web
   * tests read these marks, and `data-textures-ready` (in `startRenderer`). */
  private mark(): void {
    const loaded = [...this.loaded];
    this.canvas.dataset["scenes"] = sceneNames(loaded);
    this.canvas.dataset["prepared"] = sceneNames(loaded.filter(([, id]) => this.prepared.has(id)));
  }

  /** Posts `message` to the paint worker, if there is one. */
  private post(message: Parameters<RenderLike["post"]>[0]): void {
    void this.renderer?.post(message);
  }

  /** At the animation frame of time `time`: the seconds until the picture of this frame is on the screen. */
  ahead(time: number): number {
    this.frameTime = time;
    return this.renderer?.ahead(time) ?? 0;
  }

  add(
    index: number,
    { scene, width, height, background }: Pick<LoadedChapter, "scene" | "width" | "height" | "background">,
    captions: ShapedCaptions,
    clips: readonly PlayedClip[],
  ): void {
    // The picture takes the aspect ratio of the scene.
    this.writes.style(this.main, "--aula-ratio", `${String(width)} / ${String(height)}`);
    this.load(index, scene, captions);
    this.removeClips(index);
    const made = clips.map((clip) => this.makeClip(index, clip, background));
    this.clips.set(index, made);
    // Below the canvas: the picture over a clip is transparent, but for its screen space.
    this.canvas.before(...made.map(({ element }) => element));
  }

  thumbnail(scene: number): void {
    this.load(THUMBNAIL, scene, { outlines: new Int32Array(), blocks: [] });
  }

  onPrepared(listener: (scene: number) => void): void {
    this.preparedListener = listener;
  }

  /** The paint worker loads the scene `scene` as chapter `index`. */
  private load(index: number, scene: number, captions: ShapedCaptions): void {
    void this.renderer?.post({ kind: "add", index, id: scene, captions }).then((prepared) => {
      if (prepared == null) return;
      this.prepared.add(prepared.id);
      this.mark();
      this.preparedListener(prepared.id);
    });
    this.loaded.set(index, scene);
    this.mark();
    if (this.shown === index) this.seconds = -1;
  }

  remove(index: number): void {
    if (!this.loaded.delete(index)) return;
    this.mark();
    this.removeClips(index);
    this.post({ kind: "remove", index });
    if (this.shown === index) this.shown = null;
  }

  show(index: number | null | undefined, seconds: number, ambientSeconds: number, behind: Behind): void {
    if (this.box.hidden) return;
    const shown = index != null && this.loaded.has(index) ? index : null;
    // The paint worker paints the scene at exactly this second, with the ambient motion at its second
    // (#1247): the ambient motion is drawn as at 1×.
    const at = shown == null ? 0 : seconds;
    const view = shown == null ? 0 : ambientSeconds;
    if (shown !== this.shown) {
      this.canvas.hidden = shown == null;
      if (shown == null) {
        this.putBelow(null);
        delete this.canvas.dataset["index"];
      } else this.canvas.dataset["index"] = sceneName(shown);
      this.shown = shown;
      this.seconds = -1;
    }
    // A picture that the worker did not take is asked again at the next animation frame.
    if (
      (at !== this.seconds || view !== this.ambientSeconds || behind !== this.behind) &&
      this.renderer?.show({ kind: "show", index: shown, seconds: at, ambientSeconds: view, behind }) !== false
    ) {
      this.seconds = at;
      this.ambientSeconds = view;
      this.behind = behind;
    }
    if (shown != null) this.onSettled();
  }

  /** Gives the page the URLs of the saved files of the clips. */
  clipUrls(url: (name: string) => Promise<Either<unknown, string>>): void {
    this.clipUrl = url;
  }

  /** The notice of the video (`VideoState.theme.notice`, null for none):
   * the side column shows it. The clips of the video always stop above the reserved notice band. */
  notice(text: string | null | undefined): void {
    if (text !== this.side.state.notice) this.publish({ notice: text });
  }

  /** Shows the failure `reason` of the clip `clip`, once (`fail`), naming the clip file. Later failures of the same clip — its `error` event and
   * its rejected `play()` can both report one undecodable file — show nothing again, and `embed`
   * asks `play()` no more for a clip that has failed. */
  private failClip(clip: ShownClip, reason: string): void {
    if (clip.failed) return;
    clip.failed = true;
    this.fail(fill(this.strings.clip.failed, { path: clip.path, reason }));
  }

  /** Makes the element of `clip` of chapter `index`, hidden: the browser loads its file now. */
  private makeClip(index: number, clip: PlayedClip, background: string): ShownClip {
    const element = this.document.createElement("div");
    element.className = "embed absolute inset-0";
    element.hidden = true;
    const media = this.document.createElement(clip.kind === "video" ? "video" : "audio");
    media.preload = "auto";
    media.volume = this.level;
    if (media instanceof HTMLVideoElement) media.playsInline = true;
    const state: ShownClip = { element, media, picture: hasPicture(clip), path: clip.path, failed: false };
    const gone = (): boolean => this.clips.get(index)?.includes(state) !== true;
    // A clip the browser cannot load or decode fails here (a missing file never gets a `src`, so
    // it fails in the `clipUrl` handler below instead). Code 1 (`MEDIA_ERR_ABORTED`) is the fetch
    // stopped at our own pause, seek, `src` change or removal — the only author of this element
    // is this page — so it shows nothing; each other code is the clip's defect, shown once.
    media.addEventListener("error", () => {
      if (gone()) return;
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
        if (gone()) return;
        if (found._tag === "Left") {
          this.failClip(state, errorText(found.left));
          return;
        }
        picture.src = found.right;
      });
      pictures.push(picture);
    }
    for (const picture of pictures) {
      picture.className = "block size-full object-contain";
    }
    if (pictures.length > 0) {
      // The box of the picture in the stage (in full screen the stage is wider or higher than
      // the picture), in the background colour. The clip is above the reserved notice band at its bottom edge.
      const picture = "min(100cqh, 100cqw / (var(--aula-ratio)))";
      const box = this.document.createElement("div");
      box.style.cssText = `position:absolute;left:calc(50cqw - ${picture} * var(--aula-ratio) / 2);width:calc(${picture} * var(--aula-ratio));top:calc(50cqh - ${picture} / 2);height:calc(${picture});padding-bottom:calc(${picture} * ${String(NOTICE_BAND / FRAME_HEIGHT)});background:${background}`;
      box.append(...pictures);
      element.classList.add("[container-type:size]");
      element.append(box);
    }
    if (clip.kind === "sound") element.append(media);
    // A failed read shows its reason with the path of the clip in the project, never a silent poster.
    void this.clipUrl(clip.file).then((found) => {
      if (gone()) return;
      if (found._tag === "Left") {
        this.failClip(state, errorText(found.left));
        return;
      }
      media.src = found.right;
    });
    return state;
  }

  /** Removes the clips of chapter `index`. */
  private removeClips(index: number): void {
    for (const clip of this.clips.get(index) ?? []) {
      clip.element.remove();
      if (this.below === clip) this.below = null;
      if (this.clip === clip) this.clip = null;
    }
    this.clips.delete(index);
  }

  /** Puts the picture of `clip` below the canvas, in place of the one that is there; null for none. */
  private putBelow(clip: ShownClip | null | undefined): void {
    if (this.below === clip) return;
    if (this.below != null) this.below.element.hidden = true;
    if (clip != null) clip.element.hidden = false;
    this.below = clip;
  }

  embed(clip: Clip | null | undefined): void {
    const state = clip == null ? null : this.clips.get(clip.chapter)?.[clip.place];
    if (this.clip !== state) {
      this.clip?.media.pause();
      if (state?.picture === true) this.putBelow(state);
      this.clip = state;
    }
    if (clip == null || state == null) return;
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
    for (const index of this.clips.keys()) this.removeClips(index);
    this.post({ kind: "clear" });
    this.loaded.clear();
    this.mark();
    this.shown = null;
    this.seconds = -1;
    this.canvas.hidden = true;
    delete this.canvas.dataset["index"];
    this.captionNow = null;
    this.auto = null;
    this.stage.replaceChildren(this.canvas, this.captionCanvas, this.captionText, this.waits);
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
   * column has a row for each (src/pages/side.tsx). With another voice, the starts and the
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

  /** The text of the transcript: the caption blocks of each chapter, with their times. The side column shows it (src/pages/side.tsx). A transcript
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
    this.paintWrite();
  }

  /** Shows the write button of `what`. `pressed` is called on each click of it. */
  takes(what: Writing, pressed: () => void): void {
    const name = this.strings.controls[what];
    this.writeButton.ariaLabel = name;
    this.writeButton.title = name;
    this.onWrite = pressed;
    this.paintWrite();
  }

  private paintWrite(): void {
    const none = this.shownParagraphs.every((chapter) => chapter.length === 0);
    this.writes.hidden(this.writeButton, this.onWrite == null || none);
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

  /** The share of the seek bar under `x` (a client coordinate), from 0 to 1, or null. */
  private shareAt(x: number): number | null | undefined {
    const box = this.seekBar.getBoundingClientRect();
    return box.width > 0 ? Math.min(Math.max((x - box.left) / box.width, 0), 1) : null;
  }

  /** The viewer presses the seek bar at `x` (a client coordinate): the bar and the label show the place. */
  private pressAt(x: number): void {
    const share = this.shareAt(x);
    this.hoverAt(share);
    this.paintBar(share ?? 0);
  }

  /** The player of the controls. */
  private wired(): Player {
    if (!this.player) throw new Error("the controls are not wired to a player");
    return this.player;
  }

  /** Shows the error `message`. */
  private fail(message: string): void {
    this.publish({ error: message });
    this.onSettled();
    this.onFail();
  }

  /** The web tests wait for the end of the work. */
  working(working: boolean): void {
    this.works = working;
    this.writes.attribute(this.main, "data-working", String(working));
  }

  /** Shows the caption of the latest text and the captions of the UI state: the paint worker makes its picture, as the
   * engine lays it out, and the hidden live region says its text. With the Highlight spoken word setting on (#1198), the
   * word at the position is marked. While the controls show, the caption goes up above the seek bar. The text changes
   * together with its picture, so the two cost one layout. A new mark costs none. */
  private paintCaption(): void {
    const { on, size } = setting(this.ui.state, "captions");
    const at = on ? this.captionNow : null;
    const lines = at == null ? null : this.transcribed[at.chapter]?.blocks[at.block]?.lines;
    const text = lines?.join("\n") ?? "";
    const stage = this.stage.getBoundingClientRect();
    // A hidden stage has no size: the picture waits until it shows.
    if (stage.height <= 0) {
      this.writes.text(this.captionText, text);
      return;
    }
    this.liftCaption(stage);
    if (at == null || lines == null) {
      this.askedCaption = "";
      this.captions += 1;
      this.writes.text(this.captionText, "");
      this.writes.hidden(this.captionCanvas, true);
      return;
    }
    const mark = setting(this.ui.state, "captionWords") && at.word >= 0 ? at.word : null;
    const colors = setting(this.ui.state, "captionColors");
    // The caption has the same CSS size at each size of the player.
    const pixels = this.stagePixels();
    const ask = { index: at.chapter, block: at.block, size, colors, mark, ...pixels, cssHeight: stage.height };
    const key = JSON.stringify([ask, this.loaded.get(at.chapter)]);
    if (key === this.askedCaption) return;
    this.askedCaption = key;
    void this.showCaption(ask, text);
  }

  /** Asks the paint worker for the caption `ask`, and shows it with its text `text`. It is as sharp as the screen, whatever the pixels of the
   * picture. */
  private async showCaption(ask: ToCaption, text: string): Promise<void> {
    const mine = ++this.captions;
    const caption = await this.renderer?.caption(ask);
    if (mine !== this.captions) return;
    this.writes.text(this.captionText, text);
    this.writes.hidden(this.captionCanvas, caption == null);
    if (caption == null) return;
    const { image, top } = caption;
    const pixel = ask.cssHeight / ask.height;
    this.captionTop = top * pixel;
    this.placeCaption();
    this.writes.style(this.captionCanvas, "height", `${String(image.height * pixel)}px`);
    // A write of the same size costs a layout too.
    if (this.captionCanvas.width !== image.width) this.captionCanvas.width = image.width;
    if (this.captionCanvas.height !== image.height) this.captionCanvas.height = image.height;
    this.captionCanvas.getContext("bitmaprenderer")?.transferFromImageBitmap(image);
  }

  /** Moves the caption above the seek bar while the controls show, in whole pixels of the screen. */
  private liftCaption(stage: DOMRect): void {
    const shown = controlsShown(this.ui.state);
    const key = JSON.stringify([shown, stage.height]);
    if (key === this.lifted) return;
    this.lifted = key;
    const ratio = this.document.defaultView?.devicePixelRatio ?? 1;
    const lift = shown ? Math.max(0, stage.bottom - this.seekBar.getBoundingClientRect().top) : 0;
    this.lift = Math.round(lift * ratio) / ratio;
    this.placeCaption();
  }

  /** Puts the caption at its place. A transform costs no layout. */
  private placeCaption(): void {
    this.writes.style(this.captionCanvas, "transform", `translateY(${String(this.captionTop - this.lift)}px)`);
  }

  /** The caption of this frame (`captionAt`), or null. */
  caption(at: CaptionPlace | null | undefined): void {
    this.captionNow = at;
    this.paintCaption();
  }

  /** Shows the loading indicator of `moment` (null: none): the step that the player waits for
   * (`waitText`) and the spinner on the chapter that it waits for (where the ready part ends, the
   * chapter that the text names), else on the chapter at the position. The status line says it to a screen reader. The page keeps
   * no flag of its own: each call sets every mark from `moment`, and changes only what is different
   * in the DOM. */
  private indicate(moment: Moment | null | undefined): void {
    const wait = moment?.loading ? moment.wait : null;
    const chapter = wait ? ("chapter" in wait ? wait.chapter : moment?.chapter) : null;
    if (chapter !== this.side.state.busy) this.publish({ busy: chapter });
    this.writes.text(this.busy, wait ? waitText(wait, this.strings) : "");
    this.writes.attribute(this.busy, "data-wait", wait?.kind);
    // The center buttons hide while the indicator shows.
    this.writes.attribute(this.box, "data-loading", wait ? "true" : null);
  }

  /** The controls at one animation frame, only from `moment`. While `moment.loading`, the page
   * shows what the player waits for (playback.ts). */
  render(moment: Moment): void {
    const { now, duration, playback } = moment;
    this.indicate(moment);
    this.writes.attribute(this.seekBar, "max", String(duration));
    const time = `${clockOf(now)} / ${clockOf(duration)}`;
    // The value of the seek bar is for a screen reader: it changes at most once a second while the
    // video plays (with the time text), and at once on a jump or a change of the playback state.
    const jump = Math.abs(now - this.last.now) > 0.25;
    const { dragging } = this.ui.state.controls;
    if (!dragging && (time !== this.last.time || jump || playback !== this.last.playback || playback !== "playing"))
      this.writes.value(this.seekBar, String(now));
    this.last = { now, playback, time };
    this.fitPicture(moment);
    this.writes.attribute(this.seekBar, "aria-valuetext", seekText(now, duration, moment.readyEnd, this.strings));
    if (!dragging && !this.pressed) this.paintBar(duration > 0 ? now / duration : 0);
    this.moment = moment;
    this.paintReady(moment);
    this.paintTip();
    this.writes.text(this.time, time);
    this.writes.attribute(this.main, "data-playback", playback);
    this.writes.attribute(this.box, "data-center", moment.center);
    // The name of the play button says what a press does, as its icon shows.
    const { pause, play, watchAgain } = this.strings.controls;
    const press = playback === "playing" || playback === "starting" ? pause : playback === "ended" ? watchAgain : play;
    this.writes.attribute(this.playButton, "aria-label", press);
    this.writes.attribute(this.centerPlay, "aria-label", press);
    // The controls can hide while the video plays: the UI state changes only when that changes.
    const playing = playback === "playing" && !moment.waiting;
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
   * and the part that loads now; null: none. The ready parts are one gradient, and the
   * part that loads a clip of its stripes, so a change needs no layout: the bar changes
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

  /** What the site lists (null: it failed): the pages of the list show it, and a click on a video there
   * calls `onViewerChoice` with its name (`choose`). */
  videos(listing: Listing | null | undefined): void {
    this.publish({ listing: listing ?? { title: "", description: null, playlists: [], pages: false } });
  }

  /** Shows the video `name` as the chosen one: the controls work, and the title block names it. */
  pick(name: string): void {
    this.publish({ chosen: name, opening: null });
    this.playButton.disabled = false;
    this.seekBar.disabled = false;
    if (!this.ui.state.chosen) this.send({ type: "chosen" });
  }

  /** Sets the output volume of the sound and of the clip that shows. */
  private loudness(value: number): void {
    this.level = value;
    this.output(value);
    for (const clip of [...this.clips.values()].flat()) clip.media.volume = value;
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
    this.writeButton.addEventListener("click", () => {
      this.send({ type: "write click" });
      this.onWrite?.();
    });
    // A key moves the bar from the value that it has, and the browser sends no event when the value stays the same. The
    // value can be old: an animation frame writes it, at most once a second during play. So the bar takes the position of
    // the player before the browser moves it.
    this.seekBar.addEventListener("keydown", () => {
      this.writes.value(this.seekBar, String(player.position()));
    });
    // The bar follows the viewer's key, before the player seeks.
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
    // A finger or the button of the mouse is down on the seek bar: the bar and the label follow it, and the page seeks when it
    // goes up. The page reads the place itself, the same place that the label names. The slider of the browser does not move:
    // it starts from its own value, which can be old.
    this.seekBar.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      this.pressed = true;
      this.seekBar.setPointerCapture(event.pointerId);
      this.pressAt(event.clientX);
    });
    this.seekBar.addEventListener("pointermove", (event) => {
      if (this.pressed) this.pressAt(event.clientX);
    });
    this.seekBar.addEventListener("pointerup", (event) => {
      if (!this.pressed) return;
      this.pressed = false;
      if (isTouch(event)) this.hoverAt(null);
      player.seek((this.shareAt(event.clientX) ?? 0) * Number(this.seekBar.max));
    });
    this.seekBar.addEventListener("pointercancel", () => {
      this.pressed = false;
      this.hoverAt(null);
    });
    this.seekBar.addEventListener("mousedown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      // The focus of a click, not of the keyboard: it does not hold the controls on the picture.
      this.seekBar.focus({ preventScroll: true, focusVisible: false });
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
