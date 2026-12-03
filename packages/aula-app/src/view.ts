// The page: the list of videos (each one time, numbered, under the heading of its section, the
// chosen one highlighted), the player's controls and pictures (lottie-web's light SVG build), the
// "Next" button at the end of a video, the chapters, the status line and errors. markup.ts holds
// the markup.

import lottie, { type AnimationItem } from "lottie-web/build/player/lottie_light";
import type { Diagnostic } from "@beff/aula/text";

import type { LottieAnimation, TimelineChapter, Video } from "@beff/aula-project";
import type { Moment, Player, View } from "./player.ts";
import { bar, clock } from "./timeline.ts";
import { diagnosticText } from "./build/protocol.ts";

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
  readonly volume: HTMLInputElement;
  readonly fullscreen: HTMLButtonElement;
  readonly alert: HTMLElement;
  readonly notes: HTMLElement;
  readonly chapterList: HTMLElement;
  readonly statusbar: HTMLElement;
  readonly nextButton: HTMLButtonElement;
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
  /** True while the viewer drags the seek bar. */
  dragging = false;
  /** Called on a chapter click with its start. */
  onChapter: (start: number) => void = () => undefined;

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
    this.volume = find(this.box, ".volume", HTMLInputElement);
    this.fullscreen = find(this.box, ".fullscreen", HTMLButtonElement);
    this.alert = find(this.main, ".error", HTMLElement);
    this.notes = find(this.main, ".warnings", HTMLElement);
    this.chapterList = find(this.main, ".chapters", HTMLElement);
    this.statusbar = find(document, ".statusbar", HTMLElement);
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
      rendererSettings: { preserveAspectRatio: "xMidYMid meet", progressiveLoad: true },
    });
    const old = this.pictures.get(index);
    old?.animation.destroy();
    old?.element.remove();
    if (this.shown === index) this.shown = null;
    this.pictures.set(index, { element, animation: item });
    return item.totalFrames;
  }

  show(index: number | null, frame: number): void {
    const picture = index === null ? undefined : this.pictures.get(index);
    const shown = picture ? index : null;
    if (shown !== this.shown) {
      for (const [at, other] of this.pictures) other.element.hidden = at !== shown;
      this.shown = shown;
    }
    picture?.animation.goToAndStop(frame, true);
  }

  clear(): void {
    for (const picture of this.pictures.values()) picture.animation.destroy();
    this.pictures.clear();
    this.shown = null;
    this.stage.replaceChildren();
    this.chapterList.replaceChildren();
    this.ticks.replaceChildren();
    this.alert.hidden = true;
    this.notes.hidden = true;
  }

  /** The chapters below the player and their ticks on the seek bar. */
  chapters(chapters: readonly TimelineChapter[], duration: number): void {
    const items = chapters.map((chapter) => {
      const button = this.document.createElement("button");
      button.classList.toggle("pending", !chapter.complete);
      const at = this.document.createElement("span");
      at.className = "at";
      at.textContent = clock(chapter.start);
      button.append(at, chapter.title);
      button.addEventListener("click", () => {
        this.onChapter(chapter.start);
      });
      const item = this.document.createElement("li");
      item.append(button);
      return item;
    });
    this.chapterList.replaceChildren(...items);
    const marks = chapters.slice(1).map((chapter) => {
      const mark = this.document.createElement("span");
      mark.style.left = `${String((100 * chapter.start) / duration)}%`;
      return mark;
    });
    this.ticks.replaceChildren(...marks);
  }

  status(text: string): void {
    this.statusbar.textContent = text;
    this.statusbar.hidden = text === "";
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
  }

  recover(): void {
    this.alert.hidden = true;
  }

  /** Shows the text of each warning, or nothing when there is none. */
  warn(diagnostics: readonly Diagnostic[]): void {
    this.notes.hidden = diagnostics.length === 0;
    if (diagnostics.length === 0) return;
    const text = this.document.createElement("p");
    text.textContent = "The timing warnings of the drawn chapters:";
    const log = this.document.createElement("pre");
    log.textContent = diagnostics.map((d) => diagnosticText(d)).join("\n");
    this.notes.replaceChildren(text, log);
  }

  build(state: "running" | "failed" | "done"): void {
    this.main.dataset["build"] = state;
  }

  /** The controls at one animation frame. */
  render(moment: Moment): void {
    this.seekBar.max = String(moment.duration);
    if (!this.dragging) this.seekBar.value = String(moment.now);
    this.seekBar.style.background = bar(moment.now, moment.duration, moment.ready);
    this.time.textContent = `${clock(moment.now)} / ${clock(moment.duration)}`;
    this.main.dataset["playback"] = moment.playback;
    this.nextButton.hidden = moment.playback !== "ended" || this.nextButton.dataset["name"] === undefined;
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

  /** The list of videos, in order; a click on one calls `choose` with its name, to play. A click on
   * the chosen video plays it. Each video shows its number (its place in the list, across the
   * sections) and its title; a list of one video shows no number. The videos of a section come
   * under its heading. */
  videos(videos: readonly Video[], choose: (name: string, play: boolean) => void): void {
    const nav = find(this.document, "nav", HTMLElement);
    find(nav, ":scope > .muted", HTMLElement).hidden = videos.length > 0;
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
      level(this.mute.ariaPressed === "true" ? 0 : Number(this.volume.value));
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
