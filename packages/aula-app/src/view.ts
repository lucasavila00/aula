// The page: the list of videos (each one time, numbered, under the heading of its section, the
// chosen one highlighted), the player's controls and pictures (lottie-web's light SVG build), the
// "Next" button at the end of a video, the chapters and errors. markup.ts holds
// the markup.

import lottie, { type AnimationItem } from "lottie-web/build/player/lottie_light";
import type { Diagnostic } from "@beff/aula-core/text";

import type { LottieAnimation, TimelineChapter, Video } from "@beff/aula-project";
import type { Clip, Moment, Player, View } from "./player.ts";
import { bar, clock } from "./timeline.ts";
import { diagnosticText } from "./build/protocol.ts";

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

export class Page implements View {
  readonly main: HTMLElement;
  readonly box: HTMLElement;
  readonly stage: HTMLElement;
  readonly playButton: HTMLButtonElement;
  readonly seekBar: HTMLInputElement;
  readonly ticks: HTMLElement;
  readonly time: HTMLElement;
  readonly mute: HTMLButtonElement;
  readonly captions: HTMLButtonElement;
  readonly captionLine: HTMLElement;
  /** The loading indicator on the stage: a status line, empty when nothing loads. */
  readonly busy: HTMLElement;
  readonly volume: HTMLInputElement;
  readonly fullscreen: HTMLButtonElement;
  readonly alert: HTMLElement;
  readonly chapterList: HTMLElement;
  readonly nextButton: HTMLButtonElement;
  /** The buttons of the chapters, by index. */
  private chapterButtons: HTMLButtonElement[] = [];
  /** The chapter that the page marks as loading; null when none. It is always what the page
   * shows: only `loading` changes it, so a frame with no wait always hides the indicator. */
  private loadingChapter: number | null = null;
  /** The latest caption text from the player; shown when captions are on. */
  private captionText: string | null = null;
  /** Each loaded chapter's picture, by index. */
  private pictures = new Map<number, { element: HTMLElement; animation: AnimationItem }>();
  private shown: number | null = null;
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

  readonly document: Document;

  constructor(document: Document) {
    this.document = document;
    this.main = find(document, "main", HTMLElement);
    this.box = find(this.main, ".player", HTMLElement);
    this.stage = find(this.box, ".stage", HTMLElement);
    this.playButton = find(this.box, ".play", HTMLButtonElement);
    this.seekBar = find(this.box, ".seek", HTMLInputElement);
    this.ticks = find(this.box, ".ticks", HTMLElement);
    this.time = find(this.box, ".time", HTMLElement);
    this.mute = find(this.box, ".mute", HTMLButtonElement);
    this.captions = find(this.box, ".captions", HTMLButtonElement);
    this.captionLine = find(this.box, ".caption", HTMLElement);
    this.busy = find(this.box, ".busy", HTMLElement);
    this.volume = find(this.box, ".volume", HTMLInputElement);
    this.fullscreen = find(this.box, ".fullscreen", HTMLButtonElement);
    this.alert = find(this.main, ".error", HTMLElement);
    this.chapterList = find(this.main, ".chapters", HTMLElement);
    this.nextButton = find(this.box, ".next", HTMLButtonElement);
    this.nextButton.addEventListener("click", () => {
      const name = this.nextButton.dataset["name"];
      if (name !== undefined) this.pick(name, true);
    });
  }

  add(index: number, animation: LottieAnimation): number {
    const element = this.document.createElement("div");
    element.hidden = true;
    element.dataset["index"] = String(index);
    this.stage.append(element);
    const item = lottie.loadAnimation({
      container: element,
      renderer: "svg",
      loop: false,
      autoplay: false,
      animationData: animation,
      // lottie-web makes the elements of a layer when the layer first shows, not all of them
      // (hundreds) at the load: the load holds the page's thread for less than a millisecond.
      // A picture fills the box that its layer says, as the preview and the export draw it.
      rendererSettings: {
        preserveAspectRatio: "xMidYMid meet",
        imagePreserveAspectRatio: "none",
        progressiveLoad: true,
      },
    });
    const old = this.pictures.get(index);
    old?.animation.destroy();
    old?.element.remove();
    if (this.shown === index) this.shown = null;
    this.pictures.set(index, { element, animation: item });
    return item.totalFrames;
  }

  remove(index: number): void {
    const old = this.pictures.get(index);
    if (!old) return;
    old.animation.destroy();
    old.element.remove();
    this.pictures.delete(index);
    if (this.shown === index) this.shown = null;
  }

  show(index: number | null, frame: number): void {
    const picture = index === null ? undefined : this.pictures.get(index);
    const shown = picture ? index : null;
    if (shown !== this.shown) {
      for (const [at, other] of this.pictures) other.element.hidden = at !== shown;
      this.shown = shown;
    }
    picture?.animation.goToAndStop(frame, true);
    if (picture) this.onSettled();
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
    for (const picture of this.pictures.values()) picture.animation.destroy();
    this.pictures.clear();
    this.shown = null;
    this.captionText = null;
    this.stage.replaceChildren(this.captionLine, this.busy);
    this.paintCaption();
    // The indicator goes with the video: hide it before its buttons go.
    this.loading(null);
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
    // The indicator stays as it is: the new button of the chapter that loads gets its mark.
    if (this.loadingChapter !== null) this.chapterButtons[this.loadingChapter]?.setAttribute("aria-busy", "true");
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
    this.main.dataset["build"] = state;
    if (state === "failed") this.onSettled();
  }

  /** Shows or hides the caption line from the latest text and the captions button. */
  private paintCaption(): void {
    const on = this.captions.ariaPressed !== "false";
    const text = on ? this.captionText : null;
    if (text === null || text === "") {
      this.captionLine.hidden = true;
      this.captionLine.textContent = "";
      return;
    }
    this.captionLine.hidden = false;
    this.captionLine.textContent = text;
  }

  /** The active caption text for this frame, or null. */
  caption(text: string | null): void {
    this.captionText = text;
    this.paintCaption();
  }

  /** Shows the loading indicator on the player, and marks chapter `chapter` as loading; null
   * hides it. The status line says it to a screen reader. */
  private loading(chapter: number | null): void {
    if (chapter === this.loadingChapter) return;
    const old = this.loadingChapter === null ? undefined : this.chapterButtons[this.loadingChapter];
    old?.removeAttribute("aria-busy");
    const button = chapter === null ? undefined : this.chapterButtons[chapter];
    button?.setAttribute("aria-busy", "true");
    this.busy.textContent = chapter === null ? "" : "Loading…";
    this.loadingChapter = chapter;
  }

  /** The controls at one animation frame. With `loading`, the page shows that the chapter at the
   * position loads (loading.ts). */
  render(moment: Moment, loading = false): void {
    this.loading(loading ? moment.chapter : null);
    this.seekBar.max = String(moment.duration);
    if (!this.dragging) this.seekBar.value = String(moment.now);
    this.seekBar.style.background = bar(moment.now, moment.duration);
    this.time.textContent = `${clock(moment.now)} / ${clock(moment.duration)}`;
    this.main.dataset["playback"] = moment.playback;
    this.nextButton.hidden = moment.playback !== "ended" || this.nextButton.dataset["name"] === undefined;
    this.caption(moment.caption);
  }

  /** Names the video after the chosen one on the "Next" button; none: the button stays hidden. */
  private nextVideo(): void {
    const at = this.listed.findIndex((video) => video.name === this.selected);
    const next = at < 0 ? undefined : this.listed[at + 1];
    if (next === undefined) {
      this.nextButton.removeAttribute("data-name");
      this.nextButton.hidden = true;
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
