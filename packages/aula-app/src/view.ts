// The page (#1039): the player's controls and pictures, the "Next" button at the end of a video,
// the title of the site, the title block, the errors, and the panels of the transcript, of the
// chapters and of the videos (each
// video one time, numbered, under the heading of its section, the chosen one marked). markup.ts
// holds the markup, and app.css lays it out for each width. The UI state (src/ui/) shows or hides
// the controls over the picture.
//
// The pictures are on one canvas on the stage, which the render worker (src/render/) controls: the
// page gives it the scene of each chapter and, on each animation frame, the frame to show. The
// worker samples and paints it off the page's thread.

import { sceneInfo } from "@beff/aula-core/sampler";
import type { Diagnostic } from "@beff/aula-core/text";

import { NARRATORS, type Voice } from "@beff/aula-core";
import {
  nextOf,
  readyEnd,
  type Span,
  type Subtitle,
  type TimelineChapter,
  titleOf,
  type Video,
  viewHref,
  VIEWS,
  viewSwitch,
} from "@beff/aula-video";
import type { RenderLike } from "./render/client.ts";
import type { ToRender } from "./render/protocol.ts";
import type { Wait } from "./playback.ts";
import type { Clip, Moment, Player, Transcribed, View } from "./player.ts";
import { barStep, chapterAt, clock } from "./timeline.ts";
import { diagnosticText } from "./build/protocol.ts";
import { Writes } from "./writes.ts";
import { browserEdge, type Outside } from "./ui/edge.ts";
import { listen, uiDom } from "./ui/render.ts";
import { level, type ListPanel, setting, start as startState, type UiEvent, type UiState } from "./ui/state.ts";
import { createUi, type Ui } from "./ui/ui.ts";

/** Seconds that a playing clip can differ from the player's clock before the page seeks it. */
const DRIFT = 0.25;

const MIME: Record<string, string> = {
  mp4: "video/mp4",
  webm: "video/webm",
  wav: "audio/wav",
  mp3: "audio/mpeg",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
};

/** The media type of a clip file, from its extension. */
const mime = (path: string): string => MIME[path.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";

const find = <T extends Element>(root: ParentNode, selector: string, kind: new () => T): T => {
  const found = root.querySelector(selector);
  if (!(found instanceof kind)) throw new Error(`the page has no ${selector}`);
  return found;
};

/** `done/total`, after a space; nothing when the total is not known. */
const count = ({ done, total }: { done: number; total: number }, unit = ""): string =>
  total > 0 ? ` ${String(done)}/${String(total)}${unit}` : "";

/** The text of the loading indicator for `wait`: the step that the player waits for, with its
 * progress when the player knows it. */
function waitText(wait: Wait): string {
  if (wait.kind === "build") return "Building the video…";
  if (wait.kind === "voice") {
    const share = wait.total > 0 ? Math.floor((100 * wait.received) / wait.total) : 0;
    return `Loading the voice ${NARRATORS[wait.voice].name}… ${String(share)}%`;
  }
  if (wait.kind === "start") return `Starting the voice ${NARRATORS[wait.voice].name}…`;
  if (wait.kind === "music") return `Loading music…${count(wait)}`;
  if (wait.kind === "speak")
    return `Making the speech of ${wait.chapter === 0 ? "the title card" : `chapter ${String(wait.chapter)}`}…${count(wait, wait.total === 1 ? " cue" : " cues")}`;
  if (wait.kind === "draw")
    return wait.chapter === 0 ? "Drawing the title card…" : `Drawing chapter ${String(wait.chapter)}…`;
  return `Making the narration…${count(wait, " sentences")}`;
}

/** The state of video second `at` in words, for the tooltip of the seek bar: "Ready" in a ready
 * part, what the build makes in the part that it makes now, else "Not made yet". */
export function placeState(moment: Pick<Moment, "ready" | "making">, at: number): string {
  if (readyEnd(moment.ready, at) > at) return "Ready";
  const { making } = moment;
  if (making && making.start <= at && at < making.end) return waitText(making.wait);
  return "Not made yet";
}

/** True when the caption block `b` is the block `old`: the same times, text and word starts. */
const sameBlock = (b: Subtitle, old: Subtitle | undefined): boolean =>
  b.start === old?.start &&
  b.end === old.end &&
  b.text === old.text &&
  b.words.every((w, j) => w.start === old.words[j]?.start);

/** True when `chapter` has the title and the text of the blocks of `old`; the times may differ. */
const sameText = (chapter: Transcribed, old: Transcribed | undefined): boolean =>
  chapter.title === old?.title &&
  chapter.texts.length === old.texts.length &&
  chapter.texts.every(
    (t, j) =>
      t.text === old.texts[j]?.text &&
      t.words.length === old.texts[j].words.length &&
      t.words.every((w, k) => w === old.texts[j]?.words[k]),
  );

/** True when `chapter` is `old`: the same title, start, text and times. */
const sameChapter = (chapter: Transcribed, old: Transcribed | undefined): boolean => {
  if (!sameText(chapter, old) || chapter.start !== old?.start) return false;
  const [blocks, before] = [chapter.blocks, old.blocks];
  if (blocks === null || before === null) return blocks === before;
  return blocks.length === before.length && blocks.every((b, j) => sameBlock(b, before[j]));
};

/** A chapter of the transcript: its section, the paragraph of each block, the time button of each
 * block, and the span of each word of each block. A new `chapter` with the same text keeps the
 * elements, and its times are written into them. */
interface Drawn {
  chapter: Transcribed;
  section: HTMLElement;
  rows: HTMLElement[];
  times: HTMLButtonElement[];
  words: HTMLSpanElement[][];
}

/** The kind of the input of `event`: a pen is a mouse. */
const isTouch = (event: PointerEvent): boolean => event.pointerType === "touch";

/** The label of the seek bar for video second `at`: its time, the title of its chapter and its
 * state in words ("2:14 · The bundle · Ready"). */
export function placeLabel(
  moment: Pick<Moment, "ready" | "making">,
  chapters: readonly TimelineChapter[],
  at: number,
): string {
  const chapter = chapters[chapterAt(chapters, at)]?.title;
  return [clock(at), chapter, placeState(moment, at)].filter((word) => word !== undefined).join(" · ");
}

/** A part of the video as text, in seconds: "start-end". */
const span = ({ start, end }: Span): string => `${start.toFixed(3)}-${end.toFixed(3)}`;

/** The text of the seek slider for a screen reader: the position, the length, and how far the
 * ready sound goes from the position. */
export function seekText(now: number, duration: number, ready: number): string {
  const state = ready > now ? `ready to ${clock(ready)}` : "not ready";
  return `${clock(now)} of ${clock(duration)}, ${state}`;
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
  readonly captionLine: HTMLElement;
  /** The loading indicator on the stage: a status line, empty when nothing loads, and the "Cancel"
   * of the load of a voice. */
  readonly waits: HTMLElement;
  readonly busy: HTMLElement;
  readonly voiceCancel: HTMLButtonElement;
  readonly volume: HTMLInputElement;
  readonly fullscreen: HTMLButtonElement;
  readonly alert: HTMLElement;
  readonly chapterList: HTMLElement;
  /** The text of the Transcript panel, in a box with its own scroll: for each drawn chapter, its
   * heading and its caption blocks (#1202). */
  readonly transcriptText: HTMLElement;
  readonly nextButton: HTMLButtonElement;
  /** The settings button (a cog) and its menu (#987): a main panel with a row for each setting and
   * its value. The Narrator row opens the dialog of the voices: the player's setting of the voice
   * (#934). The Captions row opens its submenu in the same menu: it shows or hides the captions,
   * and sets their size. */
  readonly settings: HTMLButtonElement;
  readonly menu: HTMLElement;
  /** The center play button of touch. */
  readonly centerPlay: HTMLButtonElement;
  /** The title of the chosen video, and its sections and its place in the list. */
  readonly videoTitle: HTMLElement;
  readonly videoMeta: HTMLElement;
  /** The side column, with the title block, the tabs and their panels. */
  readonly side: HTMLElement;
  readonly videoPanel: HTMLElement;
  /** The chapters of the video, for the label of the seek bar. */
  private timeline: readonly TimelineChapter[] = [];
  /** The chapter at the position on the last frame. */
  private current = -1;
  /** True while a finger is down on the seek bar. */
  private touching = false;
  /** The player of the controls (`wire` sets it). */
  private player: Player | null = null;
  /** The text of the label of the seek bar, and its width: the page measures it only when the
   * text changes. */
  private tipWidth = { text: "", width: 0 };
  /** The UI state of the controls (src/ui/, #1049): the settings menu, the captions, the sound,
   * the voice setting and its dialog, the banner and the toast. */
  private readonly ui: Ui;
  /** The voice that speaks the video, in the build tag of the Info dialog. */
  private voiceTag: HTMLElement | null = null;
  /** The buttons of the chapters, by index. */
  private chapterButtons: HTMLButtonElement[] = [];
  /** The chapters of the transcript, with their elements, in order; and all their caption blocks
   * in video seconds, in order (null for a block with no times), and the paragraph of each block. */
  private drawn: Drawn[] = [];
  private blocks: readonly (Subtitle | null)[] = [];
  private blockRows: HTMLElement[] = [];
  /** The span of each word of each block of the transcript (#1198). */
  private blockWords: HTMLSpanElement[][] = [];
  /** The block at the position on the last frame, or -1, and its word at the position, or -1. */
  private block = -1;
  private word = -1;
  /** The block whose words the caption line shows as spans (the mark of the spoken word, #1198),
   * and their spans; null when the caption line shows plain text. */
  private captionBlock: Subtitle | null = null;
  private captionSpans: HTMLSpanElement[] = [];
  /** The latest caption text from the player; shown when captions are on. */
  private captionText: string | null = null;
  /** The writes of the DOM that change something: on each animation frame the page writes the DOM
   * only through it. */
  private readonly writes = new Writes();
  /** The width of the seek bar, in CSS pixels and in device pixels, and the width of its head. */
  private track = { width: 0, pixels: 0, head: 12 };
  /** The share of the seek bar that shows as played, from 0 to 1. */
  private share = 0;
  /** The ready parts and the length that the seek bar shows. */
  private readyShown: { parts: readonly Span[]; duration: number } | null = null;
  /** The video second under the pointer on the seek bar, or null: the tooltip shows it. */
  private hover: number | null = null;
  /** The moment of the last frame: the tooltip reads it. */
  private moment: Moment | null = null;
  /** The position and the playback state of the last frame, and the time text that shows. */
  private last = { now: 0, playback: "", time: "" };
  /** The canvas of the pictures, which the render worker paints. */
  readonly canvas: HTMLCanvasElement;
  /** The render worker, once the canvas is its own. */
  private renderer: RenderLike | null = null;
  /** The id of the last scene given to the render worker. */
  private scenes = 0;
  /** The loaded chapters, and the id of the scene of each. */
  private loaded = new Map<number, number>();
  /** The textures that the render worker made for each loaded chapter, the ones it made again
   * too. */
  private textures = new Map<number, number>();
  /** The chapter and the frame shown last. */
  private shown: number | null = null;
  private frame = -1;
  private camera = -1;

  /** The name of the video chosen last: it stays highlighted when the list changes. */
  private selected: string | null = null;
  /** The view switch of the chosen video in the title block (#1260), and its HTML; null when the
   * video has one view. */
  private switch: { html: string; nav: HTMLElement } | null = null;
  /** The list of videos, in order. */
  private listed: readonly Video[] = [];
  /** The clip of the `embed` row that shows now. */
  private clip: { key: string; element: HTMLElement; media: HTMLMediaElement } | null = null;
  /** The blob URL of each clip file that was read. */
  private urls = new Map<string, Promise<string | null>>();
  /** Reads the bytes of a workspace file for the clips (`reads` sets it). */
  private bytes: (path: string) => Promise<Uint8Array | null> = () => Promise.resolve(null);
  /** The output volume of the page, from 0 to 1. */
  private level = 1;
  /** Sets the output volume of the sound (`wire` sets it). */
  private output: (value: number) => void = () => undefined;
  /** Called on a chapter click with its start. */
  onChapter: (start: number) => void = () => undefined;
  /** Called when the page has something to show in place of the loading splash: a picture on the
   * stage, an error or a failed build. */
  onSettled: () => void = () => undefined;
  /** Called with the name of the video that the viewer clicks: in the list, or "Next". The app
   * chooses it (`pick`). */
  onViewerChoice: (name: string) => void = () => undefined;

  readonly document: Document;

  /** The UI state that shows. */
  get uiState(): UiState {
    return this.ui.state;
  }

  /** Gives `event` to the UI, and shows the caption line of its new state. A tab that becomes
   * selected scrolls its panel at once to the current chapter or block. */
  send(event: UiEvent): void {
    const { tab } = this.ui.state;
    this.ui.send(event);
    this.paintCaption();
    if (this.ui.state.tab !== tab) this.revealCurrent();
  }

  /** Scrolls the selected panel to the current chapter, block or video. */
  private revealCurrent(): void {
    const rows: Record<ListPanel, HTMLElement | undefined> = {
      chapters: this.chapterButtons[this.current],
      transcript: this.blockRows[this.block],
      videos: this.videoList().querySelector<HTMLElement>("[aria-current=true]") ?? undefined,
    };
    const row = rows[this.ui.state.tab];
    if (row) this.reveal(row);
  }

  /** True when the viewer wants playback now. */
  wantsPlayback(): boolean {
    const { playback } = this.main.dataset;
    return playback === "playing" || playback === "starting";
  }

  /** Names the voice that speaks the video in the build tag of the Info dialog. */
  playingVoice(voice: Voice): void {
    if (!this.voiceTag) {
      const tag = this.main.querySelector(".build-tag");
      if (!(tag instanceof HTMLElement)) return;
      this.voiceTag = this.document.createElement("span");
      this.voiceTag.className = "playing-voice";
      tag.append(" · ", this.voiceTag);
    }
    const text = `voice ${voice}`;
    if (this.voiceTag.textContent !== text) this.voiceTag.textContent = text;
  }

  constructor(document: Document, outside: Outside, renderer?: () => RenderLike) {
    this.document = document;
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
    this.captionLine = find(this.box, ".caption", HTMLElement);
    this.waits = find(this.box, ".waits", HTMLElement);
    this.busy = find(this.waits, ".busy", HTMLElement);
    this.voiceCancel = find(this.waits, ".voice-cancel", HTMLButtonElement);
    this.volume = find(this.box, ".volume", HTMLInputElement);
    this.fullscreen = find(this.box, ".fullscreen", HTMLButtonElement);
    this.alert = find(this.main, ".error", HTMLElement);
    this.chapterList = find(this.main, ".chapters", HTMLElement);
    this.transcriptText = find(this.main, ".transcript", HTMLElement);
    this.nextButton = find(this.box, ".next", HTMLButtonElement);
    this.settings = find(this.box, ".settings-button", HTMLButtonElement);
    this.menu = find(this.box, ".settings-menu", HTMLElement);
    this.centerPlay = find(this.box, ".center-play", HTMLButtonElement);
    this.videoTitle = find(this.main, ".video-title", HTMLElement);
    this.videoMeta = find(this.main, ".video-meta", HTMLElement);
    this.side = find(this.main, ".side", HTMLElement);
    this.videoPanel = find(this.side, "nav", HTMLElement);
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
    });
    this.ui = createUi(dom, edge, startState());
    // A page with no hover is touch until the first pointer says otherwise. A browser that does
    // not allow full screen (an iPhone) has no full screen button.
    this.send({
      type: "browser",
      touch: view?.matchMedia("(hover: none)").matches ?? false,
      fullscreen: document.fullscreenEnabled,
    });
    // The browser's mode: Auto of the Appearance setting (#1214), at the start and at each change.
    const dark = view?.matchMedia("(prefers-color-scheme: dark)");
    const scheme = (): void => {
      this.send({ type: "scheme", mode: dark?.matches === true ? "dark" : "light" });
    };
    scheme();
    dark?.addEventListener("change", scheme);
    listen(
      dom,
      (event) => {
        this.send(event);
      },
      now,
    );
    this.canvas = document.createElement("canvas");
    this.canvas.className = "frame";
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
    new ResizeObserver(([entry]) => {
      this.writes.style(this.box, "--aula-player-height", `${String(entry?.contentRect.height ?? 0)}px`);
    }).observe(this.stage);
    this.nextButton.addEventListener("click", () => {
      const name = this.nextButton.dataset["id"];
      if (name === undefined) return;
      this.onViewerChoice(name);
    });
  }

  /** Gives the canvas to `worker`, and keeps its size in pixels the size of the stage. */
  private startRenderer(worker: RenderLike): void {
    worker.listen(({ index, id, made }) => {
      // The textures that the worker made: the web tests wait for them.
      if (this.loaded.get(index) !== id) return;
      this.textures.set(index, made);
      this.mark();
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
    const resize = (): void => worker.post({ kind: "size", ...size() });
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
  }

  /** Marks the canvas with the loaded chapters and the id of each scene ("0:1 1:4"), and the
   * textures that the worker made for each one ("1:5"): the canvas shows the chapter of its `data-index`. The web
   * tests read these marks. */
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

  add(index: number, scene: Uint8Array): number {
    const id = ++this.scenes;
    const info = sceneInfo(scene);
    // The picture takes the aspect ratio of the scene (app.css).
    this.writes.style(this.main, "--aula-ratio", `${String(info.width)} / ${String(info.height)}`);
    const copy = new Uint8Array(scene);
    this.post({ kind: "add", index, id, scene: copy });
    this.loaded.set(index, id);
    this.textures.delete(index);
    this.mark();
    if (this.shown === index) this.frame = -1;
    return info.frames;
  }

  remove(index: number): void {
    if (!this.loaded.delete(index)) return;
    this.textures.delete(index);
    this.mark();
    this.post({ kind: "remove", index });
    if (this.shown === index) this.shown = null;
  }

  show(index: number | null, frame: number, camera: number): void {
    const shown = index !== null && this.loaded.has(index) ? index : null;
    // The frame of the scene (60 a second) nearest to the clock, as the export draws it, and the
    // frame of the camera nearest to its time (#1247): the camera is drawn as at 1×.
    const whole = shown === null ? 0 : Math.round(frame);
    const view = shown === null ? 0 : Math.round(camera);
    if (shown !== this.shown) {
      this.canvas.hidden = shown === null;
      if (shown === null) delete this.canvas.dataset["index"];
      else this.canvas.dataset["index"] = String(shown);
    }
    if (shown !== this.shown || whole !== this.frame || view !== this.camera) {
      this.post({ kind: "show", index: shown, frame: whole, camera: view });
      this.shown = shown;
      this.frame = whole;
      this.camera = view;
    }
    if (shown !== null) this.onSettled();
  }

  /** Gives the page the bytes of the workspace's files (for the clips). */
  reads(bytes: (path: string) => Promise<Uint8Array | null>): void {
    this.bytes = bytes;
  }

  /** The clip files changed: the next clip reads them again. */
  forgetClips(): void {
    for (const url of this.urls.values()) void url.then((found) => found && URL.revokeObjectURL(found));
    this.urls.clear();
    this.embed(null);
  }

  /** The blob URL of the clip file `path`, or null when there is no such file. */
  private url(path: string): Promise<string | null> {
    let found = this.urls.get(path);
    if (!found) {
      found = this.bytes(path).then((bytes) =>
        bytes ? URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mime(path) })) : null,
      );
      this.urls.set(path, found);
    }
    return found;
  }

  embed(clip: Clip | null): void {
    if (!clip) {
      this.clip?.element.remove();
      this.clip = null;
      return;
    }
    if (this.clip?.key !== clip.key) {
      this.clip?.element.remove();
      const element = this.document.createElement("div");
      element.className = "embed";
      element.style.zIndex = "1";
      const media = this.document.createElement(clip.kind === "video" ? "video" : "audio");
      media.preload = "auto";
      media.volume = this.level;
      if (media instanceof HTMLVideoElement) media.playsInline = true;
      const pictures: HTMLElement[] = [];
      if (clip.kind === "video") pictures.push(media);
      else if (clip.image !== undefined) {
        const picture = this.document.createElement("img");
        void this.url(clip.image).then((found) => {
          if (found) picture.src = found;
        });
        pictures.push(picture);
      }
      for (const picture of pictures) {
        picture.style.cssText = "width:100%;height:100%;object-fit:contain;display:block";
      }
      if (pictures.length > 0) element.style.background = clip.background;
      element.append(...pictures);
      if (clip.kind === "sound") element.append(media);
      this.stage.append(element);
      this.clip = { key: clip.key, element, media };
      const key = clip.key;
      void this.url(clip.path).then((found) => {
        if (found && this.clip?.key === key) media.src = found;
      });
    }
    const { media } = this.clip;
    if (media.readyState === 0) return;
    // The clip follows the speed of the player (#1151): the browser keeps the pitch of its sound.
    if (media.playbackRate !== clip.speed) media.playbackRate = clip.speed;
    const drift = Math.abs(media.currentTime - clip.offset);
    if (clip.playing) {
      if (media.paused || drift > DRIFT) media.currentTime = clip.offset;
      // The browser can refuse a play (no click yet) or cut it short (a pause while it loads): the
      // next frame asks again, so the page does not fail on it.
      // oxlint-disable-next-line aula/no-catch, aula/no-swallow -- the play that a browser refuses or interrupts is asked again on the next animation frame
      if (media.paused) void media.play().catch(() => undefined);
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
    this.frame = -1;
    this.canvas.hidden = true;
    delete this.canvas.dataset["index"];
    this.captionText = null;
    this.stage.replaceChildren(this.canvas, this.captionLine, this.waits);
    this.paintCaption();
    this.indicate(null);
    this.chapterList.replaceChildren();
    this.chapterButtons = [];
    this.timeline = [];
    this.current = -1;
    this.transcript([]);
    this.ticks.replaceChildren();
    this.readyShown = null;
    this.moment = null;
    this.paintReady(null);
    this.paintTip();
    this.alert.hidden = true;
  }

  /** The rows of the chapters, and their gaps on the seek bar: each chapter is a segment of the
   * bar. A row has the number of its chapter (the number of its card: the title card is first and
   * has none), its title, its start under the title and its length (the next start less its
   * start). While the build runs, the starts and the length change: each row keeps its button and
   * gets its new text, so the focus on a row stays, and only the rows over the count go. */
  chapters(chapters: readonly TimelineChapter[], duration: number): void {
    this.timeline = chapters;
    for (const button of this.chapterButtons.splice(chapters.length)) button.parentElement?.remove();
    for (const [index, chapter] of chapters.entries()) {
      const button = this.chapterButtons[index] ?? this.chapterRow(index);
      const end = chapters[index + 1]?.start ?? duration;
      // Chapter 0 is the title card.
      const number = index > 0 ? `${String(index)}.` : "";
      const lead = this.span("lead", "");
      if (index > 0) lead.append(this.span("number", number));
      const text = this.span("text", "");
      text.append(this.span("title", chapter.title), this.span("sub at", clock(chapter.start)));
      button.replaceChildren(lead, text, this.span("trail", clock(end - chapter.start)));
      button.setAttribute(
        "aria-label",
        [number, clock(chapter.start), chapter.title].filter((part) => part !== "").join(" "),
      );
    }
    const marks = chapters.slice(1).map((chapter) => {
      const mark = this.document.createElement("span");
      mark.style.left = `${String((100 * chapter.start) / duration)}%`;
      return mark;
    });
    this.ticks.replaceChildren(...marks);
  }

  /** The text of the transcript: for each chapter, its title as a heading, then a paragraph for
   * each of its caption blocks, which starts with the start of the block as a button, then the
   * text of the block, a span for each word. A click on a word gives its start, and a click on the
   * start the start of the block. A chapter with no times (not drawn) has grey rows (`untimed`)
   * with no time button, and a click on one gives the start of the chapter (#1252). A chapter whose
   * title and text do not change keeps its elements, so the focus in it stays (#1231): its new
   * times are written into them. Only a new or changed text gets new elements. */
  transcript(chapters: readonly Transcribed[]): void {
    const same =
      chapters.length === this.drawn.length &&
      chapters.every((chapter, i) => sameChapter(chapter, this.drawn[i]?.chapter));
    if (same) return;
    // The block indexes change: the marks of the current block go, and the next frame marks it again.
    const row = this.blockRows[this.block];
    if (row) this.writes.attribute(row, "aria-current", null);
    for (const mark of this.blockWords[this.block] ?? []) this.writes.attribute(mark, "aria-current", null);
    const old = [...this.drawn];
    this.drawn = chapters.map((chapter) => {
      const at = old.findIndex((one) => sameText(chapter, one.chapter));
      const kept = at === -1 ? undefined : old.splice(at, 1)[0];
      if (!kept) return this.drawChapter(chapter);
      kept.chapter = chapter;
      this.writeTimes(kept);
      return kept;
    });
    for (const gone of old) gone.section.remove();
    // The kept sections stay in the DOM: a section is inserted only where it is not.
    let next = this.transcriptText.firstChild;
    for (const { section } of this.drawn) {
      if (section === next) next = section.nextSibling;
      else this.transcriptText.insertBefore(section, next);
    }
    this.blocks = this.drawn.flatMap(
      (one): readonly (Subtitle | null)[] => one.chapter.blocks ?? one.chapter.texts.map(() => null),
    );
    this.blockRows = this.drawn.flatMap((one) => one.rows);
    this.blockWords = this.drawn.flatMap((one) => one.words);
    this.block = -1;
    this.word = -1;
  }

  /** The section of the transcript for `chapter`: its heading, then a paragraph for each block. */
  private drawChapter(chapter: Transcribed): Drawn {
    const section = this.document.createElement("section");
    const heading = this.document.createElement("h3");
    heading.textContent = chapter.title;
    section.append(heading);
    const drawn: Drawn = { chapter, section, rows: [], times: [], words: [] };
    for (const [j, block] of chapter.texts.entries()) {
      const row = this.document.createElement("p");
      row.className = "cue";
      // A click on a row with no times plays from the start of its chapter.
      row.addEventListener("click", () => {
        if (drawn.chapter.blocks === null) this.onChapter(drawn.chapter.start);
      });
      const at = this.document.createElement("button");
      at.type = "button";
      at.className = "at";
      at.addEventListener("click", () => {
        const start = drawn.chapter.blocks?.[j]?.start;
        if (start !== undefined) this.onChapter(start);
      });
      const text = this.span("text", "");
      const words = this.words(block.text, block.words, text, " ");
      text.addEventListener("click", (event) => {
        const word = event.target instanceof Element ? event.target.closest(".word") : null;
        const index = words.findIndex((one) => one === word);
        const start = drawn.chapter.blocks?.[j]?.words[index]?.start;
        if (start !== undefined) this.onChapter(start);
      });
      row.append(at, text);
      section.append(row);
      drawn.rows.push(row);
      drawn.times.push(at);
      drawn.words.push(words);
    }
    this.writeTimes(drawn);
    return drawn;
  }

  /** Writes the times of `drawn.chapter` into its rows: the start of each block in its button, or,
   * with no times, the class `untimed` and no button. */
  private writeTimes(drawn: Drawn): void {
    for (const [j, row] of drawn.rows.entries()) {
      const block = drawn.chapter.blocks?.[j];
      row.classList.toggle("untimed", !block);
      const at = drawn.times[j];
      if (!at) continue;
      this.writes.hidden(at, !block);
      if (!block) continue;
      this.writes.text(at, clock(block.start));
      this.writes.attribute(at, "aria-label", `Play from ${clock(block.start)}`);
    }
  }

  /** Puts a span for each of `words` in `into`, with a space between two words, and `lineBreak`
   * where `text` breaks its line; the spans. */
  private words(text: string, words: readonly string[], into: HTMLElement, lineBreak: string): HTMLSpanElement[] {
    const breaks = text.match(/[ \n]/gu) ?? [];
    return words.map((word, i) => {
      if (i > 0) into.append(breaks[i - 1] === "\n" ? lineBreak : " ");
      const made = this.span("word", word);
      into.append(made);
      return made;
    });
  }

  /** Marks the caption block at video second `now` as the current one (the block that the
   * captions show), and its word at `now`: the last one whose start is at or before it (#1198).
   * The transcript scrolls to a new block. */
  private paintBlock(now: number): void {
    const index = this.blocks.findIndex((b) => b !== null && b.start <= now && now < b.end);
    const word = this.blocks[index]?.words.findLastIndex((w) => w.start <= now) ?? -1;
    if (index === this.block && word === this.word) return;
    for (const [at, row] of this.blockRows.entries())
      this.writes.attribute(row, "aria-current", at === index ? "true" : null);
    for (const [at, mark] of (this.blockWords[this.block] ?? []).entries())
      this.writes.attribute(mark, "aria-current", this.block === index && at === word ? "true" : null);
    for (const [at, mark] of (this.blockWords[index] ?? []).entries())
      this.writes.attribute(mark, "aria-current", at === word ? "true" : null);
    const row = this.blockRows[index];
    if (row && index !== this.block) this.reveal(row);
    this.block = index;
    this.word = word;
  }

  /** A span with the class `className` and the text `text`. */
  /** A new row at the end of the chapter list, for the chapter `index`: a click gives its start. */
  private chapterRow(index: number): HTMLButtonElement {
    const button = this.document.createElement("button");
    button.className = "row";
    button.addEventListener("click", () => {
      const chapter = this.timeline[index];
      if (chapter) this.onChapter(chapter.start);
    });
    const item = this.document.createElement("li");
    item.append(button);
    this.chapterList.append(item);
    this.chapterButtons.push(button);
    return button;
  }

  private span(className: string, text: string): HTMLSpanElement {
    const made = this.document.createElement("span");
    made.className = className;
    made.textContent = text;
    return made;
  }

  /** Shows the title of the site: the heading of the Videos panel, the name of the list. */
  siteTitle(title: string): void {
    this.writes.text(find(this.document, ".site-title", HTMLElement), title);
  }

  /** Shows the chosen video in the title block: "3. Its title", then its sections and "Video 3 of
   * 5"; a list of one video has no number. */
  private paintTitle(): void {
    const at = this.listed.findIndex((video) => video.id === this.selected);
    const video = this.listed[at];
    if (video === undefined) return;
    const { title, meta } = titleOf(this.listed, at);
    this.writes.text(this.videoTitle, title);
    this.writes.text(this.videoMeta, meta);
    // The view switch (#1260), under the title and the place: the links of the views of the video.
    const html = viewSwitch(video.id, video.views, "video", this.moment?.mark ?? null);
    if (html === this.switch?.html) return;
    this.switch?.nav.remove();
    this.switch = null;
    if (html === "") return;
    this.videoMeta.insertAdjacentHTML("afterend", html);
    const nav = this.videoMeta.nextElementSibling;
    if (nav instanceof HTMLElement) this.switch = { html, nav };
  }

  /** Puts the place at the position in the links of the view switch: a link opens its view there. */
  private paintSwitch(moment: Moment): void {
    if (this.switch === null || this.selected === null) return;
    for (const link of this.switch.nav.querySelectorAll<HTMLAnchorElement>("a[data-view]")) {
      const view = VIEWS.find((one) => one.name === link.dataset["view"]);
      if (view) this.writes.attribute(link, "href", viewHref(this.selected, view.name, moment.mark));
    }
  }

  /** Scrolls the tab panel of `row`, the one box with its own scroll, to show `row`. The page
   * never scrolls for it. A panel that does not show does not scroll. */
  private reveal(row: HTMLElement): void {
    const side = row.closest<HTMLElement>("[role=tabpanel]");
    if (!side || side.scrollHeight <= side.clientHeight) return;
    const shown = side.getBoundingClientRect();
    const at = row.getBoundingClientRect();
    if (at.top < shown.top) side.scrollTop -= shown.top - at.top;
    else if (at.bottom > shown.bottom) side.scrollTop += at.bottom - shown.bottom;
  }

  /** The share of the seek bar under `x` (a client coordinate), from 0 to 1, or null. */
  private shareAt(x: number): number | null {
    const box = this.seekBar.getBoundingClientRect();
    return box.width > 0 ? Math.min(Math.max((x - box.left) / box.width, 0), 1) : null;
  }

  /** The player of the controls. */
  private wired(): Player {
    if (!this.player) throw new Error("the controls are not wired to a player");
    return this.player;
  }

  /** Shows `message`, and the text of each diagnostic under it. */
  fail(message: string, diagnostics: readonly Diagnostic[] = []): void {
    const text = this.document.createElement("p");
    text.textContent = message;
    this.alert.replaceChildren(text);
    if (diagnostics.length > 0) {
      const log = this.document.createElement("pre");
      log.textContent = diagnostics.map((d) => diagnosticText(d)).join("\n");
      this.alert.append(log);
    }
    this.alert.hidden = false;
    this.onSettled();
  }

  recover(): void {
    this.alert.hidden = true;
  }

  build(state: "running" | "failed" | "done"): void {
    this.writes.attribute(this.main, "data-build", state);
    if (state === "failed") this.onSettled();
  }

  /** Shows or hides the caption line from the latest text and the captions of the UI state. With
   * the Spoken word setting on (#1198), the line is a span for each word of the current block of the
   * transcript, and the word at the position is marked, as in the transcript. */
  private paintCaption(): void {
    const text = setting(this.ui.state, "captions").on ? (this.captionText ?? "") : "";
    this.writes.hidden(this.captionLine, text === "");
    const block = this.blocks[this.block];
    if (setting(this.ui.state, "captionWords") && text !== "" && block?.text === text) {
      if (this.captionBlock !== block) {
        this.captionLine.replaceChildren();
        this.captionSpans = this.words(
          block.text,
          block.words.map((w) => w.text),
          this.captionLine,
          "\n",
        );
        this.captionBlock = block;
      }
      for (const [at, mark] of this.captionSpans.entries())
        this.writes.attribute(mark, "aria-current", at === this.word ? "true" : null);
      return;
    }
    if (this.captionBlock !== null) {
      // The spans go: the text that `writes` kept for the line may be this text, so it is set here.
      this.captionBlock = null;
      this.captionSpans = [];
      this.captionLine.textContent = text;
    }
    this.writes.text(this.captionLine, text);
  }

  /** The active caption text for this frame, or null. */
  caption(text: string | null): void {
    this.captionText = text;
    this.paintCaption();
  }

  /** Shows the loading indicator of `moment` (null: none): the step that the player waits for
   * (`waitText`) and the ring on the chapter that it waits for (where the ready part ends, the
   * chapter that the text names), else on the chapter at the position, or the error of a failed
   * build. The
   * "Cancel" shows while a voice loads. The status line says it to a screen reader. The page keeps
   * no flag of its own: each call sets every mark from `moment`, and changes only what is different
   * in the DOM. */
  private indicate(moment: Moment | null): void {
    const wait = moment?.loading ? moment.wait : null;
    const chapter = wait ? ("chapter" in wait ? wait.chapter : moment?.chapter) : null;
    for (const [index, button] of this.chapterButtons.entries()) {
      this.writes.attribute(button, "aria-busy", index === chapter ? "true" : null);
    }
    const error = moment?.error ?? null;
    this.writes.text(this.busy, error ?? (wait ? waitText(wait) : ""));
    this.writes.attribute(this.busy, "data-wait", error === null ? (wait?.kind ?? null) : "failed");
    this.writes.hidden(this.voiceCancel, error !== null || (wait?.kind !== "voice" && wait?.kind !== "start"));
    // The center buttons hide while the indicator shows (app.css).
    this.writes.attribute(this.box, "data-loading", error !== null || wait ? "true" : null);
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
    this.writes.attribute(this.seekBar, "aria-valuetext", seekText(now, duration, moment.readyEnd));
    if (!dragging && !this.touching) this.paintBar(duration > 0 ? now / duration : 0);
    this.moment = moment;
    this.paintReady(moment);
    this.paintTip();
    this.writes.text(this.time, time);
    this.writes.attribute(this.main, "data-playback", playback);
    // The name of the play button says what a press does, as its icon shows.
    const press = playback === "playing" || playback === "starting" ? "Pause" : "Play";
    this.writes.attribute(this.playButton, "aria-label", press);
    this.writes.attribute(this.centerPlay, "aria-label", press);
    // The controls can hide while the video plays: the UI state changes only when that changes.
    const playing = playback === "playing" && !moment.waiting && moment.error === null;
    if (playing !== this.ui.state.controls.playing) this.send({ type: "playing", playing });
    this.paintCurrent(moment.chapter);
    this.paintSwitch(moment);
    this.paintBlock(now);
    this.writes.hidden(this.nextButton, playback !== "ended" || this.nextButton.dataset["id"] === undefined);
    this.caption(moment.caption);
  }

  /** Marks the chapter `index` (the one at the position) as the current one, and shows it in its
   * panel. */
  private paintCurrent(index: number): void {
    for (const [at, button] of this.chapterButtons.entries())
      this.writes.attribute(button, "aria-current", at === index ? "true" : null);
    const row = this.chapterButtons[index];
    if (index !== this.current && row) this.reveal(row);
    this.current = index;
  }

  /** Shows `share` of the seek bar as played, to the nearest device pixel: the played part and the
   * head move with a transform, and only when they move by a pixel. */
  private paintBar(share: number): void {
    this.share = Math.min(Math.max(share, 0), 1);
    const { width, pixels } = this.track;
    const shown = pixels > 0 ? barStep(this.share, pixels) / pixels : this.share;
    this.writes.style(this.played, "transform", `scaleX(${String(shown)})`);
    // The head stays on the bar, as the thumb of a range input does: its left edge goes from 0 to
    // the width less its own width (app.css).
    this.writes.style(this.head, "transform", `translateX(${String(shown * Math.max(0, width - this.track.head))}px)`);
  }

  /** Shows the ready parts of `moment` on the seek bar (only when the list or the length changes),
   * and the part that the build makes now; null: none. The ready parts are one gradient, and the
   * part that is being made a clip of its stripes, so a change needs no layout: the bar changes
   * while the video plays. Each one keeps its parts in seconds in `data-span` ("start-end", the
   * parts apart with a space). */
  private paintReady(moment: Moment | null): void {
    const ready = moment?.ready ?? [];
    const making = moment?.making ?? null;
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
    if (at === null || !moment || moment.duration <= 0) {
      this.writes.hidden(this.tip, true);
      return;
    }
    const text = placeLabel(moment, this.timeline, at * moment.duration);
    this.writes.text(this.tip, text);
    this.writes.hidden(this.tip, false);
    if (this.tipWidth.text !== text) this.tipWidth = { text, width: this.tip.offsetWidth };
    const half = this.tipWidth.width / 2;
    const x = Math.min(Math.max(at * this.track.width, half), Math.max(half, this.track.width - half));
    this.writes.style(this.tip, "left", `${String(Math.round(x))}px`);
  }

  /** The pointer is over the share `share` of the seek bar, from 0 to 1, or not on it (null): the
   * label shows that place. */
  hoverAt(share: number | null): void {
    this.hover = share;
    this.paintTip();
  }

  /** Names the video after the chosen one on the "Next" button; none: the button stays hidden. */
  private nextVideo(): void {
    const next = nextOf(
      this.listed,
      this.listed.findIndex((video) => video.id === this.selected),
    );
    if (next === null) {
      this.nextButton.removeAttribute("data-id");
      this.writes.hidden(this.nextButton, true);
      return;
    }
    this.nextButton.dataset["id"] = next.video.id;
    this.nextButton.textContent = next.label;
  }

  /** The list of the Videos panel. */
  private videoList(): HTMLElement {
    return find(this.videoPanel, ":scope > ol", HTMLElement);
  }

  /** Shows or hides the loading state in the Videos panel while the video list is being loaded. */
  listing(loading: boolean): void {
    find(this.videoPanel, ".loading", HTMLElement).hidden = !loading;
    if (loading) {
      this.send({ type: "videos", many: true });
      find(this.videoPanel, ".empty", HTMLElement).hidden = true;
      this.videoList().replaceChildren();
    }
  }

  /** The list of videos, in order; a click on one calls `onViewerChoice` with its name. Each row
   * shows its number (its place in the list, across the sections; the chosen one has a "playing"
   * mark in its place), its title and, under it, its id; a list of one video shows no number. The
   * videos of a section come under its heading, and a section in a section is indented a little
   * more. A list of one video has no Videos tab. */
  videos(videos: readonly Video[]): void {
    find(this.videoPanel, ".loading", HTMLElement).hidden = true;
    find(this.videoPanel, ".empty", HTMLElement).hidden = videos.length > 0;
    this.send({ type: "videos", many: videos.length !== 1 });
    this.listed = videos;
    const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className = ""): HTMLElementTagNameMap[K] => {
      const made = this.document.createElement(tag);
      if (className !== "") made.className = className;
      return made;
    };
    const many = videos.length > 1;
    const buttons = videos.map((video, index) => {
      const button = element("button", "row");
      button.dataset["id"] = video.id;
      const lead = element("span", "lead");
      if (many) lead.append(this.span("number", `${String(index + 1)}.`));
      // The name of the row is its number and its title.
      button.setAttribute("aria-label", many ? `${String(index + 1)}. ${video.title}` : video.title);
      const text = this.span("text", "");
      text.append(this.span("title", video.title));
      button.append(lead, text);
      if (video.id === this.selected) button.setAttribute("aria-current", "true");
      return button;
    });
    for (const button of buttons) {
      button.addEventListener("click", () => {
        this.onViewerChoice(button.dataset["id"] ?? "");
      });
    }
    // The items of the list: a video, or a section with its heading and its own list of videos.
    // A section in a section is a list in its list, so each level is indented a little more.
    const top = element("ol");
    /** The open sections, from the root down: the id of each series and its list. */
    let open: { id: string; list: HTMLOListElement }[] = [];
    buttons.forEach((button, index) => {
      const item = element("li");
      // The id tells two videos with one title apart. It shows under the title, and it is the
      // description of the button: the name of the button stays its number and its title.
      const id = this.span("sub id", button.dataset["id"] ?? "");
      id.setAttribute("aria-hidden", "true");
      id.id = `video-id-${String(index)}`;
      button.setAttribute("aria-describedby", id.id);
      button.querySelector(".text")?.append(id);
      item.append(button);
      const sections = videos[index]?.sections ?? [];
      // Keep the open sections that this video is in too.
      let kept = 0;
      while (kept < open.length && kept < sections.length && open[kept]?.id === sections[kept]?.id) kept += 1;
      open = open.slice(0, kept);
      for (const [depth, section] of sections.entries()) {
        if (depth < kept) continue;
        const headingId = `section-${String(index)}-${String(depth)}`;
        const heading = element(depth === 0 ? "h3" : depth === 1 ? "h4" : "h5");
        heading.id = headingId;
        heading.textContent = section.title;
        const list = element("ol");
        list.setAttribute("aria-labelledby", headingId);
        const group = element("li", "section");
        group.append(heading, list);
        (open.at(-1)?.list ?? top).append(group);
        open.push({ id: section.id, list });
      }
      (open.at(-1)?.list ?? top).append(item);
    });
    const items = [...top.children];
    this.videoList().replaceChildren(...items);
    this.nextVideo();
    this.paintTitle();
  }

  /** Shows the video `name` as the chosen one: its row in the list is marked, the controls work,
   * the title block names it, and "Next" names the video after it. */
  pick(name: string): void {
    this.selected = name;
    for (const button of this.videoList().querySelectorAll("button")) {
      if (button.dataset["id"] === name) button.setAttribute("aria-current", "true");
      else button.removeAttribute("aria-current");
    }
    this.playButton.disabled = false;
    this.seekBar.disabled = false;
    if (!this.ui.state.chosen) this.send({ type: "chosen" });
    this.nextVideo();
    this.paintTitle();
  }

  /** Sets the output volume of the sound and of the clip that shows. */
  private loudness(value: number): void {
    this.level = value;
    this.output(value);
    if (this.clip) this.clip.media.volume = value;
  }

  /** Connects the controls to `player`. `output` sets the output volume of the sound. */
  wire(player: Player, output: (level: number) => void): void {
    this.player = player;
    this.output = output;
    this.onChapter = (start) => {
      player.chapter(start);
    };
    this.playButton.addEventListener("click", () => {
      player.toggle();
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
