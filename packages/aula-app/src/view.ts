// The page: the list of videos (each one time, numbered, under the heading of its section, the
// chosen one highlighted), the player's controls and pictures, the "Next" button at the end of a
// video, the chapters and errors. markup.ts holds the markup.
//
// The pictures are on one canvas on the stage, which the render worker (src/render/) controls: the
// page gives it the scene of each chapter and, on each animation frame, the frame to show. The
// worker samples and paints it off the page's thread.

import { sceneInfo } from "@beff/aula-core/sampler";
import type { Diagnostic } from "@beff/aula-core/text";

import { type Voice, voices } from "@beff/aula-core";
import { VOICES, type VoiceFamily } from "@beff/aula-narration";
import type { TimelineChapter, Video, VoiceChoice } from "@beff/aula-project";
import type { RenderLike } from "./render/client.ts";
import type { ToRender } from "./render/protocol.ts";
import type { Wait } from "./playback.ts";
import type { Clip, Moment, Player, View } from "./player.ts";
import { barStep, clock } from "./timeline.ts";
import { diagnosticText } from "./build/protocol.ts";
import { Writes } from "./writes.ts";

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

/** How long the toast shows. */
const TOAST_MS = 8000;

/** The models of the voices, in the order of the menu, with the name of each group. */
const MODELS: readonly { family: VoiceFamily; name: string }[] = [
  { family: "aula-voice", name: "aula-voice" },
  { family: "phonon", name: "Phonon 31M" },
];

/** `done/total`, after a space; nothing when the total is not known. */
const count = ({ done, total }: { done: number; total: number }, unit = ""): string =>
  total > 0 ? ` ${String(done)}/${String(total)}${unit}` : "";

/** The text of the loading indicator for `wait`: the step that the player waits for, with its
 * progress when the player knows it. */
function waitText(wait: Wait): string {
  if (wait.kind === "build") return "Building the video…";
  if (wait.kind === "voice") {
    const share = wait.total > 0 ? Math.floor((100 * wait.received) / wait.total) : 0;
    return `Loading the voice ${wait.voice}… ${String(share)}%`;
  }
  if (wait.kind === "music") return `Loading music…${count(wait)}`;
  if (wait.kind === "draw")
    return wait.chapter === 0 ? "Drawing the title card…" : `Drawing chapter ${String(wait.chapter)}…`;
  return `Making the narration…${count(wait, " sentences")}`;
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
  readonly ticks: HTMLElement;
  readonly time: HTMLElement;
  readonly mute: HTMLButtonElement;
  readonly captions: HTMLButtonElement;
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
  readonly nextButton: HTMLButtonElement;
  /** The settings button (a cog) and its menu: the player's setting of the voice (#934), "Use
   * recommended" and "Force <voice>". */
  readonly settings: HTMLButtonElement;
  readonly menu: HTMLElement;
  /** The setting that the menu shows, and the voice that the video recommends. */
  private choice: VoiceChoice = { forced: null, runnable: [] };
  private recommended: Voice = "aula-voice";
  /** The toast of a voice that did not load (a pick in the menu): empty when none shows. */
  readonly voiceToast: HTMLElement;
  private toastTimer: number | undefined;
  /** The voice that speaks the video, in the build tag. */
  private voiceTag: HTMLElement | null = null;
  /** Called with the viewer's choice of a voice: null is "Use recommended". */
  onVoice: (forced: Voice | null) => void = () => undefined;
  /** Called when the viewer cancels the load of a voice. */
  onCancelLoad: () => void = () => undefined;
  /** The buttons of the chapters, by index. */
  private chapterButtons: HTMLButtonElement[] = [];
  /** The latest caption text from the player; shown when captions are on. */
  private captionText: string | null = null;
  /** The writes of the DOM that change something: on each animation frame the page writes the DOM
   * only through it. */
  private readonly writes = new Writes();
  /** The width of the seek bar, in CSS pixels and in device pixels. */
  private track = { width: 0, pixels: 0 };
  /** The share of the seek bar that shows as played, from 0 to 1. */
  private share = 0;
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

  /** The name of the video chosen last: it stays highlighted when the list changes. */
  private selected: string | null = null;
  /** The list of videos, in order. */
  private listed: readonly Video[] = [];
  /** Chooses a button of the list: it plays or stays paused. */
  private select: (button: HTMLButtonElement, play: boolean) => void = () => undefined;
  /** Plays the chosen video (`wire` sets it). */
  private play: () => void = () => undefined;
  /** The clip of the `embed` row that shows now. */
  private clip: { key: string; element: HTMLElement; media: HTMLMediaElement } | null = null;
  /** The blob URL of each clip file that was read. */
  private urls = new Map<string, Promise<string | null>>();
  /** Reads the bytes of a workspace file for the clips (`reads` sets it). */
  private bytes: (path: string) => Promise<Uint8Array | null> = () => Promise.resolve(null);
  /** The output volume of the page, from 0 to 1. */
  private level = 1;
  /** True while the viewer drags the seek bar. */
  dragging = false;
  /** Called on a chapter click with its start. */
  onChapter: (start: number) => void = () => undefined;
  /** Called when the page has something to show in place of the loading splash: a picture on the
   * stage, an error or a failed build. */
  onSettled: () => void = () => undefined;
  /** Called with the name of the video that the viewer clicks: in the list, or "Next". */
  onViewerChoice: (name: string) => void = () => undefined;

  readonly document: Document;

  /** Shows the player's setting of the voice in the menu of the settings button. A page that runs
   * one voice has no setting to show. */
  voiceSetting(choice: VoiceChoice): void {
    this.choice = choice;
    this.settings.hidden = choice.runnable.length < 2;
    this.paintMenu();
  }

  /** The items of the menu: "Use recommended", then "Force <voice>" for each voice that the page
   * can run, in a group for each model (aula-voice first). Each item is a radio item of the menu. */
  private paintMenu(): void {
    const item = (forced: Voice | null, label: string): HTMLButtonElement => {
      const button = this.document.createElement("button");
      button.type = "button";
      button.role = "menuitemradio";
      button.tabIndex = -1;
      button.dataset["voice"] = forced ?? "";
      button.ariaChecked = this.choice.forced === forced ? "true" : "false";
      button.textContent = label;
      return button;
    };
    const groups = MODELS.flatMap(({ family, name }) => {
      const runnable = this.choice.runnable.filter((voice) => VOICES[voice].family === family);
      if (runnable.length === 0) return [];
      const group = this.document.createElement("span");
      group.role = "group";
      group.ariaLabel = name;
      const label = this.document.createElement("span");
      label.className = "settings-group";
      label.ariaHidden = "true";
      label.textContent = name;
      group.append(label, ...runnable.map((voice) => item(voice, `Force ${voice}`)));
      return [group];
    });
    // The item with the focus keeps it in the new items.
    const active = this.document.activeElement;
    const focused = active instanceof HTMLElement && this.menu.contains(active) ? active.dataset["voice"] : undefined;
    this.menu.replaceChildren(item(null, `Narrator: Use recommended (${this.recommended})`), ...groups);
    if (focused !== undefined)
      this.items()
        .find((e) => e.dataset["voice"] === focused)
        ?.focus();
  }

  /** The items of the menu, in order. */
  private items(): HTMLButtonElement[] {
    return [...this.menu.querySelectorAll("[role=menuitemradio]")].filter((e) => e instanceof HTMLButtonElement);
  }

  /** Opens the menu, with the focus on the checked item. */
  private openMenu(): void {
    this.menu.hidden = false;
    this.settings.ariaExpanded = "true";
    const items = this.items();
    (items.find((e) => e.ariaChecked === "true") ?? items[0])?.focus();
  }

  /** Closes the menu; `focus` gives the focus back to the settings button. */
  private closeMenu(focus: boolean): void {
    if (this.menu.hidden) return;
    this.menu.hidden = true;
    this.settings.ariaExpanded = "false";
    if (focus) this.settings.focus();
  }

  /** The settings button opens and closes its menu. In the menu, the arrows, Home and End move the
   * focus, Enter, Space or a click picks an item, and Escape or Tab closes it. A click out of it
   * closes it. */
  private wireMenu(): void {
    this.settings.addEventListener("click", () => {
      if (this.menu.hidden) this.openMenu();
      else this.closeMenu(true);
    });
    this.settings.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      this.openMenu();
    });
    this.menu.addEventListener("click", (event) => {
      const target = event.target instanceof Element ? event.target.closest("[role=menuitemradio]") : null;
      if (!(target instanceof HTMLButtonElement)) return;
      const value = target.dataset["voice"];
      this.closeMenu(true);
      this.onVoice(voices.find((voice) => voice === value) ?? null);
    });
    this.menu.addEventListener("keydown", (event) => {
      const items = this.items();
      const at = items.findIndex((e) => e === this.document.activeElement);
      const move = (to: number): void => {
        event.preventDefault();
        items[(to + items.length) % items.length]?.focus();
      };
      if (event.key === "ArrowDown") move(at + 1);
      else if (event.key === "ArrowUp") move(at - 1);
      else if (event.key === "Home") move(0);
      else if (event.key === "End") move(items.length - 1);
      else if (event.key === "Escape") {
        event.preventDefault();
        this.closeMenu(true);
      } else if (event.key === "Tab") this.closeMenu(false);
    });
    this.document.addEventListener("click", (event) => {
      if (event.target instanceof Node && !this.settings.parentElement?.contains(event.target)) this.closeMenu(false);
    });
  }

  /** Shows `text` in the toast for a few seconds. */
  toast(text: string): void {
    this.voiceToast.textContent = text;
    const window = this.document.defaultView;
    window?.clearTimeout(this.toastTimer);
    this.toastTimer = window?.setTimeout(() => {
      this.voiceToast.textContent = "";
    }, TOAST_MS);
  }

  /** True when the viewer wants playback now. */
  wantsPlayback(): boolean {
    const { playback } = this.main.dataset;
    return playback === "playing" || playback === "starting";
  }

  /** Names the voice that speaks the video in the build tag, and the recommended voice of the
   * video in the menu. */
  playingVoice(voice: Voice, recommended: Voice): void {
    if (recommended !== this.recommended) {
      this.recommended = recommended;
      this.paintMenu();
    }
    if (!this.voiceTag) {
      const footer = this.main.querySelector(".build-tag");
      if (!(footer instanceof HTMLElement)) return;
      this.voiceTag = this.document.createElement("span");
      this.voiceTag.className = "playing-voice";
      footer.append(" · ", this.voiceTag);
    }
    const text = `voice ${voice}`;
    if (this.voiceTag.textContent !== text) this.voiceTag.textContent = text;
  }

  constructor(document: Document, renderer?: () => RenderLike) {
    this.document = document;
    this.main = find(document, "main", HTMLElement);
    this.box = find(this.main, ".player", HTMLElement);
    this.stage = find(this.box, ".stage", HTMLElement);
    this.playButton = find(this.box, ".play", HTMLButtonElement);
    this.seekBar = find(this.box, ".seek", HTMLInputElement);
    this.played = find(this.box, ".played", HTMLElement);
    this.head = find(this.box, ".head", HTMLElement);
    this.ticks = find(this.box, ".ticks", HTMLElement);
    this.time = find(this.box, ".time", HTMLElement);
    this.mute = find(this.box, ".mute", HTMLButtonElement);
    this.captions = find(this.box, ".captions", HTMLButtonElement);
    this.captionLine = find(this.box, ".caption", HTMLElement);
    this.waits = find(this.box, ".waits", HTMLElement);
    this.busy = find(this.waits, ".busy", HTMLElement);
    this.voiceCancel = find(this.waits, ".voice-cancel", HTMLButtonElement);
    this.volume = find(this.box, ".volume", HTMLInputElement);
    this.fullscreen = find(this.box, ".fullscreen", HTMLButtonElement);
    this.alert = find(this.main, ".error", HTMLElement);
    this.chapterList = find(this.main, ".chapters", HTMLElement);
    this.nextButton = find(this.box, ".next", HTMLButtonElement);
    this.settings = find(this.box, ".settings-button", HTMLButtonElement);
    this.menu = find(this.box, ".settings-menu", HTMLElement);
    this.voiceToast = find(this.waits, ".voice-toast", HTMLElement);
    this.wireMenu();
    this.voiceCancel.addEventListener("click", () => {
      this.onCancelLoad();
    });
    this.canvas = document.createElement("canvas");
    this.canvas.className = "frame";
    this.canvas.hidden = true;
    this.stage.prepend(this.canvas);
    if (renderer) this.startRenderer(renderer());
    new ResizeObserver(([entry]) => {
      const width = entry?.contentRect.width ?? 0;
      const ratio = this.document.defaultView?.devicePixelRatio ?? 1;
      this.track = { width, pixels: Math.round(width * ratio) };
      this.paintBar(this.share);
    }).observe(this.seekBar);
    this.nextButton.addEventListener("click", () => {
      const name = this.nextButton.dataset["name"];
      if (name === undefined) return;
      this.onViewerChoice(name);
      this.pick(name, true);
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
    const copy = new Uint8Array(scene);
    this.post({ kind: "add", index, id, scene: copy });
    this.loaded.set(index, id);
    this.textures.delete(index);
    this.mark();
    if (this.shown === index) this.frame = -1;
    return sceneInfo(scene).frames;
  }

  remove(index: number): void {
    if (!this.loaded.delete(index)) return;
    this.textures.delete(index);
    this.mark();
    this.post({ kind: "remove", index });
    if (this.shown === index) this.shown = null;
  }

  show(index: number | null, frame: number): void {
    const shown = index !== null && this.loaded.has(index) ? index : null;
    // The frame of the scene (60 a second) nearest to the clock, as the export draws it.
    const whole = shown === null ? 0 : Math.round(frame);
    if (shown !== this.shown) {
      this.canvas.hidden = shown === null;
      if (shown === null) delete this.canvas.dataset["index"];
      else this.canvas.dataset["index"] = String(shown);
    }
    if (shown !== this.shown || whole !== this.frame) {
      this.post({ kind: "show", index: shown, frame: whole });
      this.shown = shown;
      this.frame = whole;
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
    this.ticks.replaceChildren();
    this.alert.hidden = true;
  }

  /** The chapters below the player and their ticks on the seek bar. */
  chapters(chapters: readonly TimelineChapter[], duration: number): void {
    const items = chapters.map((chapter) => {
      const button = this.document.createElement("button");
      const at = this.document.createElement("span");
      at.className = "at";
      at.textContent = clock(chapter.start);
      button.append(at, chapter.title);
      button.addEventListener("click", () => {
        this.onChapter(chapter.start);
      });
      const item = this.document.createElement("li");
      item.append(button);
      return { item, button };
    });
    this.chapterList.replaceChildren(...items.map(({ item }) => item));
    this.chapterButtons = items.map(({ button }) => button);
    const marks = chapters.slice(1).map((chapter) => {
      const mark = this.document.createElement("span");
      mark.style.left = `${String((100 * chapter.start) / duration)}%`;
      return mark;
    });
    this.ticks.replaceChildren(...marks);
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

  /** Shows or hides the caption line from the latest text and the captions button. */
  private paintCaption(): void {
    const on = this.captions.ariaPressed !== "false";
    const text = on ? (this.captionText ?? "") : "";
    this.writes.hidden(this.captionLine, text === "");
    this.writes.text(this.captionLine, text);
  }

  /** The active caption text for this frame, or null. */
  caption(text: string | null): void {
    this.captionText = text;
    this.paintCaption();
  }

  /** Shows the loading indicator of `moment` (null: none): the step that the player waits for
   * (`waitText`) and the ring on the chapter at the position, or the error of a failed build. The
   * "Cancel" shows while a voice loads. The status line says it to a screen reader. The page keeps
   * no flag of its own: each call sets every mark from `moment`, and changes only what is different
   * in the DOM. */
  private indicate(moment: Moment | null): void {
    const wait = moment?.loading ? moment.wait : null;
    const chapter = wait ? moment?.chapter : null;
    for (const [index, button] of this.chapterButtons.entries()) {
      this.writes.attribute(button, "aria-busy", index === chapter ? "true" : null);
    }
    const error = moment?.error ?? null;
    this.writes.text(this.busy, error ?? (wait ? waitText(wait) : ""));
    this.writes.attribute(this.busy, "data-wait", error === null ? (wait?.kind ?? null) : "failed");
    this.writes.hidden(this.voiceCancel, error !== null || wait?.kind !== "voice");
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
    if (
      !this.dragging &&
      (time !== this.last.time || jump || playback !== this.last.playback || playback !== "playing")
    )
      this.writes.value(this.seekBar, String(now));
    this.last = { now, playback, time };
    if (!this.dragging) this.paintBar(duration > 0 ? now / duration : 0);
    this.writes.text(this.time, time);
    this.writes.attribute(this.main, "data-playback", playback);
    this.writes.hidden(this.nextButton, playback !== "ended" || this.nextButton.dataset["name"] === undefined);
    this.caption(moment.caption);
  }

  /** Shows `share` of the seek bar as played, to the nearest device pixel: the played part and the
   * head move with a transform, and only when they move by a pixel. */
  private paintBar(share: number): void {
    this.share = Math.min(Math.max(share, 0), 1);
    const { width, pixels } = this.track;
    const shown = pixels > 0 ? barStep(this.share, pixels) / pixels : this.share;
    this.writes.style(this.played, "transform", `scaleX(${String(shown)})`);
    // The head stays on the bar, as the thumb of a range input does: its left edge goes from 0 to
    // the width less its own width (12 px, app.css).
    this.writes.style(this.head, "transform", `translateX(${String(shown * Math.max(0, width - 12))}px)`);
  }

  /** Names the video after the chosen one on the "Next" button; none: the button stays hidden. */
  private nextVideo(): void {
    const at = this.listed.findIndex((video) => video.name === this.selected);
    const next = at < 0 ? undefined : this.listed[at + 1];
    if (next === undefined) {
      this.nextButton.removeAttribute("data-name");
      this.writes.hidden(this.nextButton, true);
      return;
    }
    this.nextButton.dataset["name"] = next.name;
    this.nextButton.textContent = `Next: ${String(at + 2)}. ${next.title}`;
  }

  /** Shows or hides the loading state in the sidebar while the video list is being loaded. */
  listing(loading: boolean): void {
    const nav = find(this.document, "nav", HTMLElement);
    find(nav, ":scope > .loading", HTMLElement).hidden = !loading;
    if (loading) {
      find(nav, ":scope > .empty", HTMLElement).hidden = true;
      find(nav, ":scope > ol", HTMLElement).replaceChildren();
    }
  }

  /** The list of videos, in order; a click on one calls `choose` with its name, to play. A click on
   * the chosen video plays it. Each video shows its number (its place in the list, across the
   * sections) and its title; a list of one video shows no number. The videos of a section come
   * under its heading. */
  videos(videos: readonly Video[], choose: (name: string, play: boolean) => void): void {
    const nav = find(this.document, "nav", HTMLElement);
    find(nav, ":scope > .loading", HTMLElement).hidden = true;
    find(nav, ":scope > .empty", HTMLElement).hidden = videos.length > 0;
    this.listed = videos;
    const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className = ""): HTMLElementTagNameMap[K] => {
      const made = this.document.createElement(tag);
      if (className !== "") made.className = className;
      return made;
    };
    const buttons = videos.map((video, index) => {
      const button = element("button");
      button.dataset["name"] = video.name;
      if (videos.length > 1) {
        const number = element("span", "number");
        number.textContent = `${String(index + 1)}.`;
        button.append(number, " ");
      }
      button.append(video.title);
      button.classList.toggle("on", video.name === this.selected);
      return button;
    });
    this.select = (button, play) => {
      this.selected = button.dataset["name"] ?? null;
      for (const other of buttons) other.classList.toggle("on", other === button);
      this.playButton.disabled = false;
      this.seekBar.disabled = false;
      this.nextVideo();
      choose(button.dataset["name"] ?? "", play);
    };
    for (const button of buttons) {
      button.addEventListener("click", () => {
        this.onViewerChoice(button.dataset["name"] ?? "");
        if (button.dataset["name"] === this.selected) this.play();
        else this.select(button, true);
      });
    }
    // The items of the list: a video, or a section with its heading and its own list of videos.
    const items: HTMLLIElement[] = [];
    let section: { heading: string; list: HTMLOListElement } | null = null;
    buttons.forEach((button, index) => {
      const item = element("li");
      item.append(button);
      const heading = videos[index]?.section;
      if (heading === undefined) {
        section = null;
        items.push(item);
        return;
      }
      if (section?.heading !== heading) {
        const id = `section-${String(index)}`;
        const title = element("h2");
        title.id = id;
        title.textContent = heading;
        const list = element("ol");
        list.setAttribute("aria-labelledby", id);
        const group = element("li", "section");
        group.append(title, list);
        items.push(group);
        section = { heading, list };
      }
      section.list.append(item);
    });
    find(nav, ":scope > ol", HTMLElement).replaceChildren(...items);
    this.nextVideo();
  }

  /** Chooses the video `name` of the list, to play or paused at 0:00. */
  pick(name: string, play: boolean): void {
    for (const button of find(this.document, "nav", HTMLElement).querySelectorAll(":scope > ol button")) {
      if (button instanceof HTMLButtonElement && button.dataset["name"] === name) this.select(button, play);
    }
  }

  /** Connects the controls to `player`. `level` sets the output volume. */
  wire(player: Player, level: (volume: number) => void): void {
    const loudness = (): void => {
      this.level = this.mute.ariaPressed === "true" ? 0 : Number(this.volume.value);
      level(this.level);
      if (this.clip) this.clip.media.volume = this.level;
    };
    this.onChapter = (start) => {
      player.chapter(start);
    };
    this.play = () => {
      player.play();
    };
    const toggle = (): void => {
      player.toggle();
    };
    this.playButton.addEventListener("click", toggle);
    this.stage.addEventListener("click", toggle);
    this.seekBar.addEventListener("pointerdown", () => {
      this.dragging = true;
    });
    this.document.addEventListener("pointerup", () => {
      this.dragging = false;
    });
    // The bar follows the viewer's drag or key, before the player seeks.
    this.seekBar.addEventListener("input", () => {
      const max = Number(this.seekBar.max);
      this.paintBar(max > 0 ? Number(this.seekBar.value) / max : 0);
    });
    this.seekBar.addEventListener("change", () => {
      player.seek(Number(this.seekBar.value));
    });
    this.mute.addEventListener("click", () => {
      this.mute.ariaPressed = this.mute.ariaPressed === "true" ? "false" : "true";
      loudness();
    });
    this.captions.addEventListener("click", () => {
      this.captions.ariaPressed = this.captions.ariaPressed === "true" ? "false" : "true";
      this.paintCaption();
    });
    this.volume.addEventListener("input", () => {
      this.mute.ariaPressed = "false";
      loudness();
    });
    // A browser that does not allow full screen has no button. In a click, a request that it
    // allows does not fail.
    this.fullscreen.hidden = !this.document.fullscreenEnabled;
    this.fullscreen.addEventListener("click", () => {
      void (this.document.fullscreenElement ? this.document.exitFullscreen() : this.box.requestFullscreen());
    });
    loudness();
  }
}
