// The page (#1039): the header, the player's controls and pictures, the "Next" button at the end of
// a video, the title block, the errors, and the panels of the chapters and of the videos (each
// video one time, numbered, under the heading of its section, the chosen one marked). markup.ts
// holds the markup, and app.css lays it out for each width.
//
// The controls are over the picture. They always show while the video does not play; during play
// they hide 3 s after the last move of a mouse or the last touch, and at once when the mouse
// leaves the player. With touch a tap on the picture shows or hides them; with a mouse a click
// plays or pauses. The player's `data-input` is the kind of the last pointer.
//
// The pictures are on one canvas on the stage, which the render worker (src/render/) controls: the
// page gives it the scene of each chapter and, on each animation frame, the frame to show. The
// worker samples and paints it off the page's thread.

import { sceneInfo } from "@beff/aula-core/sampler";
import type { Diagnostic } from "@beff/aula-core/text";

import { type Voice, VOICE_INFO, type VoiceInfo, voices } from "@beff/aula-core";
import { readyEnd, type Span, type TimelineChapter, type Video, type VoiceChoice } from "@beff/aula-project";
import type { RenderLike } from "./render/client.ts";
import type { ToRender } from "./render/protocol.ts";
import type { CaptionSize, KeptCaptions } from "./parsers.ts";
import type { Wait } from "./playback.ts";
import type { Clip, Moment, Player, View } from "./player.ts";
import { barStep, chapterAt, clock } from "./timeline.ts";
import { fillScreen, TURN_MS } from "./fill-screen.ts";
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

/** How long the controls show after the last move of a mouse, the last touch or a key. */
const AWAKE_MS = 3000;

/** The seconds of a jump of the center buttons and of the arrow keys. */
const JUMP = 10;

/** The kind of the input of `event`: a pen is a mouse. */
const inputOf = (event: PointerEvent): "touch" | "mouse" => (event.pointerType === "touch" ? "touch" : "mouse");

/** The "playing" mark of the chosen video: three bars. */
const PLAYING_ICON =
  '<svg class="playing" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 6h3v8H2zM6.5 2h3v12h-3zM11 8h3v6h-3z" /></svg>';

/** The groups of the voices in the dialog of the voices, in order. */
const GROUPS: readonly VoiceInfo["accent"][] = ["British English", "American English"];

/** The sizes of the captions, in the order of the menu; app.css gives each one its font size. */
const SIZES: readonly CaptionSize[] = ["small", "medium", "large"];

/** The panels of the settings menu: the main panel, and a submenu for each of its rows. */
type Panel = "main" | "captions";

/** The name of the menu with each panel. */
const PANEL_NAMES: Record<Panel, string> = { main: "Settings", captions: "Captions" };

/** `done/total`, after a space; nothing when the total is not known. */
const count = ({ done, total }: { done: number; total: number }, unit = ""): string =>
  total > 0 ? ` ${String(done)}/${String(total)}${unit}` : "";

/** The text of the loading indicator for `wait`: the step that the player waits for, with its
 * progress when the player knows it. */
function waitText(wait: Wait): string {
  if (wait.kind === "build") return "Building the video…";
  if (wait.kind === "voice") {
    const share = wait.total > 0 ? Math.floor((100 * wait.received) / wait.total) : 0;
    return `Loading the voice ${VOICE_INFO[wait.voice].name}… ${String(share)}%`;
  }
  if (wait.kind === "start") return `Starting the voice ${VOICE_INFO[wait.voice].name}…`;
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
  /** The settings button (a cog) and its menu (#987): a main panel with a row for each setting and
   * its value. The Narrator row opens the dialog of the voices: the player's setting of the voice
   * (#934). The Captions row opens its submenu in the same menu: it shows or hides the captions,
   * and sets their size. */
  readonly settings: HTMLButtonElement;
  readonly menu: HTMLElement;
  readonly voiceDialog: HTMLDialogElement;
  /** The center buttons of touch: back 10 s, play or pause, forward 10 s. */
  readonly centerPlay: HTMLButtonElement;
  readonly jumpBack: HTMLButtonElement;
  readonly jumpForward: HTMLButtonElement;
  /** The title of the chosen video, and its sections and its place in the list. */
  readonly videoTitle: HTMLElement;
  readonly videoMeta: HTMLElement;
  /** The side column, with the panels of the chapters and of the videos. */
  readonly side: HTMLElement;
  readonly videoPanel: HTMLElement;
  /** The chapters of the video, for the label of the seek bar. */
  private timeline: readonly TimelineChapter[] = [];
  /** The chapter at the position on the last frame. */
  private current = -1;
  /** True while the video plays: the controls can hide. */
  private playing = false;
  /** The controls show until this time (`this.now()`). */
  private awakeUntil = 0;
  /** True while the mouse is over the control bar. */
  private overBar = false;
  /** True while a finger is down on the seek bar. */
  private touching = false;
  /** The panel of the menu that shows. */
  private panel: Panel = "main";
  /** The size of the captions. */
  private size: CaptionSize = "medium";
  /** The setting that the menu shows, and the voice that the video recommends. */
  private choice: VoiceChoice = { picked: null, runnable: [] };
  private recommended: Voice = "aula-voice";
  /** The toast of a voice that did not load (a pick in the menu): empty when none shows. */
  readonly voiceToast: HTMLElement;
  private toastTimer: number | undefined;
  /** The voice that speaks the video, in the build tag. */
  private voiceTag: HTMLElement | null = null;
  /** Called with the viewer's choice of a voice: null is "Use recommended". */
  onVoice: (picked: Voice | null) => void = () => undefined;
  /** Called with the captions after the viewer changes them. */
  onCaptions: (captions: KeptCaptions) => void = () => undefined;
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

  /** Shows the player's setting of the voice in the dialog of the voices. A page that runs one
   * voice has no setting to show: the main panel of the menu has no Narrator row. */
  voiceSetting(choice: VoiceChoice): void {
    this.choice = choice;
    this.find(this.panelOf("main"), "[data-open=narrator]").hidden = choice.runnable.length < 2;
    this.paintVoices();
  }

  /** The element `selector` in `root`. */
  private find(root: ParentNode, selector: string): HTMLElement {
    return find(root, selector, HTMLElement);
  }

  /** The element of the panel `panel` of the menu. */
  private panelOf(panel: Panel): HTMLElement {
    return this.find(this.menu, `[data-panel=${panel}]`);
  }

  /** The rows of the dialog of the voices: "Use recommended (<name>)", then a section for each
   * group (British English with aula-voice first, then American English), with each voice that the
   * page can run: its name, its gender and its description. The row of the setting has
   * `aria-current`. The Narrator row of the menu shows the voice of the setting. */
  private paintVoices(): void {
    const row = (picked: Voice | null, label: string, description: string): HTMLButtonElement => {
      const button = this.document.createElement("button");
      button.type = "button";
      button.dataset["voice"] = picked ?? "";
      if (this.choice.picked === picked) button.ariaCurrent = "true";
      const name = this.document.createElement("span");
      name.className = "voice-name";
      name.textContent = label;
      button.append(name);
      // The name of the row is the name of the voice; its description describes it.
      button.ariaLabel = label;
      if (description !== "") {
        const text = this.document.createElement("span");
        text.className = "voice-description";
        text.id = `voice-description-${picked ?? ""}`.replace("/", "-");
        text.textContent = description;
        button.setAttribute("aria-describedby", text.id);
        button.append(text);
      }
      return button;
    };
    const sections = GROUPS.flatMap((group, index) => {
      const runnable = this.choice.runnable.filter((voice) => VOICE_INFO[voice].accent === group);
      if (runnable.length === 0) return [];
      // Female voices first, as the demo of Phonon lists them.
      const sorted = [
        ...runnable.filter((v) => VOICE_INFO[v].gender === "female"),
        ...runnable.filter((v) => VOICE_INFO[v].gender !== "female"),
      ];
      const section = this.document.createElement("section");
      const heading = this.document.createElement("h3");
      heading.id = `voices-group-${String(index)}`;
      heading.textContent = group;
      section.setAttribute("aria-labelledby", heading.id);
      section.append(
        heading,
        ...sorted.map((voice) => {
          const { name, gender, description } = VOICE_INFO[voice];
          return row(voice, `${name} (${gender})`, description);
        }),
      );
      return [section];
    });
    const recommended = VOICE_INFO[this.recommended].name;
    this.find(this.voiceDialog, ".voices-list").replaceChildren(
      row(null, `Use recommended (${recommended})`, ""),
      ...sections,
    );
    // A short value, as the Captions row has: "Auto · <name>" for "Use recommended", else the
    // name of the voice. The word "recommended" is in the dialog, where there is room for it.
    this.rowValue(
      "narrator",
      this.choice.picked === null ? `Auto · ${recommended}` : VOICE_INFO[this.choice.picked].name,
    );
  }

  /** Shows `value` in the row `open` of the main panel of the menu. The row is one line: a value
   * that is too long ends with "…" (app.css), so the full text is the name of the row and its
   * tooltip: "Narrator: Auto · aula-voice". */
  private rowValue(open: "narrator" | "captions", value: string): void {
    const row = this.find(this.panelOf("main"), `[data-open=${open}]`);
    const name = row.querySelector(".name")?.textContent ?? "";
    this.writes.text(this.find(row, ".value"), value);
    this.writes.attribute(row, "aria-label", `${name}: ${value}`);
    this.writes.attribute(row, "title", `${name}: ${value}`);
  }

  /** Opens the dialog of the voices, with the focus on the voice of the setting. It is modal: the
   * rest of the page is inert while it shows. */
  private openVoices(): void {
    this.closeMenu(false);
    this.voiceDialog.showModal();
    this.voiceDialog.querySelector<HTMLElement>("[aria-current=true]")?.focus();
  }

  /** Closes the dialog of the voices, and gives the focus back to the settings button. */
  private closeVoices(): void {
    if (this.voiceDialog.open) this.voiceDialog.close();
    this.settings.focus();
  }

  /** The dialog of the voices: a click on a voice picks it and closes the dialog; Escape, "Close"
   * or a click on the backdrop closes it. The focus goes back to the settings button. */
  private wireVoices(): void {
    this.voiceDialog.addEventListener("click", (event) => {
      // A click on the backdrop is a click on the dialog itself.
      if (event.target === this.voiceDialog) {
        this.closeVoices();
        return;
      }
      const target = event.target instanceof Element ? event.target.closest("button") : null;
      if (!target) return;
      if (target.classList.contains("voices-close")) {
        this.closeVoices();
        return;
      }
      const value = target.dataset["voice"];
      if (value === undefined) return;
      this.closeVoices();
      this.onVoice(voices.find((voice) => voice === value) ?? null);
    });
    // Escape: the browser closes the dialog.
    this.voiceDialog.addEventListener("close", () => {
      if (this.document.activeElement === this.document.body || this.voiceDialog.contains(this.document.activeElement))
        this.settings.focus();
    });
  }

  /** The Captions submenu and row from the captions button and the size: the checked items, and
   * the value "On · Medium" or "Off". */
  private paintCaptionMenu(): void {
    const on = this.captions.ariaPressed !== "false";
    const panel = this.panelOf("captions");
    for (const item of panel.querySelectorAll<HTMLElement>("[data-show]"))
      item.ariaChecked = String(item.dataset["show"] === String(on));
    for (const item of panel.querySelectorAll<HTMLElement>("[data-size]"))
      item.ariaChecked = String(item.dataset["size"] === this.size);
    const size = this.size.charAt(0).toUpperCase() + this.size.slice(1);
    this.rowValue("captions", on ? `On · ${size}` : "Off");
    this.writes.attribute(this.captionLine, "data-size", this.size);
  }

  /** The items of the panel that shows, in order. */
  private items(): HTMLButtonElement[] {
    return [...this.panelOf(this.panel).querySelectorAll("[role^=menuitem]")].filter(
      (e): e is HTMLButtonElement => e instanceof HTMLButtonElement && !e.hidden,
    );
  }

  /** Shows the panel `panel` of the menu, with the focus on `focus`: the first or the last item, the
   * checked item (else the first), an item, or null: no move of the focus. Only the menu's own
   * subtree changes. */
  private showPanel(panel: Panel, focus: "first" | "last" | "checked" | HTMLElement | null): void {
    if (panel !== this.panel) {
      this.panelOf(this.panel).hidden = true;
      this.panelOf(panel).hidden = false;
      this.menu.ariaLabel = PANEL_NAMES[panel];
      this.panel = panel;
    }
    const items = this.items();
    const target =
      focus === "first"
        ? items[0]
        : focus === "last"
          ? items.at(-1)
          : focus === "checked"
            ? (items.find((e) => e.ariaChecked === "true") ?? items[0])
            : focus;
    target?.focus();
  }

  /** Opens the menu on its main panel, with the focus on its first or last row. The menu is always
   * laid out: it opens and closes with its visibility (app.css), so the stage needs no layout. */
  private openMenu(focus: "first" | "last"): void {
    this.settings.ariaExpanded = "true";
    this.showPanel("main", focus);
  }

  /** Closes the menu; `focus` gives the focus back to the settings button. The next open shows
   * the main panel. */
  private closeMenu(focus: boolean): void {
    if (this.settings.ariaExpanded !== "true") return;
    this.settings.ariaExpanded = "false";
    if (focus) this.settings.focus();
    if (this.panel !== "main") this.showPanel("main", null);
  }

  /** The menu button rules of WAI-ARIA (APG). The settings button opens and closes the menu: Enter,
   * Space, Down or a click opens it on its first row, Up on its last row. In the menu, Up, Down, Home
   * and End move the focus; Right, Enter or a click on the Captions row opens its submenu, with the
   * focus on its checked item, and Enter or a click on the Narrator row opens the dialog of the
   * voices; Left or "Back" goes back to the main panel. Escape closes the menu and gives the
   * focus back to the settings button; Tab or a click out of the menu closes it. */
  private wireMenu(): void {
    this.settings.addEventListener("click", () => {
      if (this.settings.ariaExpanded === "true") this.closeMenu(true);
      else this.openMenu("first");
    });
    this.settings.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      this.openMenu(event.key === "ArrowUp" ? "last" : "first");
    });
    /** Back to the main panel, with the focus on the row of the submenu. */
    const back = (): void => {
      const from = this.panel;
      this.showPanel("main", this.find(this.panelOf("main"), `[data-open=${from}]`));
    };
    this.menu.addEventListener("click", (event) => {
      const target = event.target instanceof Element ? event.target.closest("[role^=menuitem]") : null;
      if (!(target instanceof HTMLButtonElement)) return;
      const { open, show, size } = target.dataset;
      if (open === "narrator") this.openVoices();
      else if (open === "captions") this.showPanel(open, "checked");
      else if (target.classList.contains("back")) back();
      else if (show !== undefined) this.showCaptions(show === "true");
      else if (size !== undefined) {
        this.size = SIZES.find((s) => s === size) ?? "medium";
        this.showCaptions(true);
      }
    });
    this.menu.addEventListener("keydown", (event) => {
      const items = this.items();
      const at = items.findIndex((e) => e === this.document.activeElement);
      const move = (to: number): void => {
        event.preventDefault();
        items[(to + items.length) % items.length]?.focus();
      };
      const open = items[at]?.dataset["open"];
      if (event.key === "ArrowDown") move(at + 1);
      else if (event.key === "ArrowUp") move(at - 1);
      else if (event.key === "Home") move(0);
      else if (event.key === "End") move(items.length - 1);
      else if (event.key === "ArrowRight" && open === "captions") {
        event.preventDefault();
        this.showPanel(open, "checked");
      } else if (event.key === "ArrowLeft" && this.panel !== "main") {
        event.preventDefault();
        back();
      } else if (event.key === "Escape") {
        event.preventDefault();
        this.closeMenu(true);
      } else if (event.key === "Tab") this.closeMenu(false);
    });
    this.document.addEventListener("click", (event) => {
      if (event.target instanceof Node && !this.menu.contains(event.target) && !this.settings.contains(event.target))
        this.closeMenu(false);
    });
  }

  /** Shows or hides the captions (the viewer's change): the captions button and "Show" of the menu
   * are one setting. */
  private showCaptions(on: boolean): void {
    this.captionSetting({ on, size: this.size });
    this.onCaptions({ on, size: this.size });
  }

  /** Shows the captions setting `captions`. */
  captionSetting(captions: KeptCaptions): void {
    this.size = captions.size;
    this.captions.ariaPressed = String(captions.on);
    this.paintCaption();
    this.paintCaptionMenu();
  }

  /** Shows `text` in the toast for `ms` milliseconds. */
  toast(text: string, ms = TOAST_MS): void {
    this.voiceToast.textContent = text;
    const window = this.document.defaultView;
    window?.clearTimeout(this.toastTimer);
    this.toastTimer = window?.setTimeout(() => {
      this.voiceToast.textContent = "";
    }, ms);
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
      this.paintVoices();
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
    this.ready = find(this.box, ".bar .ready", HTMLElement);
    this.making = find(this.box, ".bar .making", HTMLElement);
    this.tip = find(this.box, ".track .tip", HTMLElement);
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
    this.voiceDialog = find(this.box, ".voices", HTMLDialogElement);
    this.voiceToast = find(this.waits, ".voice-toast", HTMLElement);
    this.centerPlay = find(this.box, ".center-play", HTMLButtonElement);
    this.jumpBack = find(this.box, ".back10", HTMLButtonElement);
    this.jumpForward = find(this.box, ".forward10", HTMLButtonElement);
    this.videoTitle = find(this.main, ".video-title", HTMLElement);
    this.videoMeta = find(this.main, ".video-meta", HTMLElement);
    this.side = find(this.main, ".side", HTMLElement);
    this.videoPanel = find(this.side, "nav", HTMLElement);
    this.wireMenu();
    this.wirePanels();
    this.wireControls();
    this.wireVoices();
    this.paintCaptionMenu();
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
      this.track = { width, pixels: Math.round(width * ratio), head: this.head.offsetWidth };
      this.paintBar(this.share);
    }).observe(this.seekBar);
    // The height of the player: the settings menu is not higher than the picture less the bar.
    new ResizeObserver(([entry]) => {
      this.box.style.setProperty("--aula-player-height", `${String(entry?.contentRect.height ?? 0)}px`);
    }).observe(this.box);
    this.nextButton.addEventListener("click", () => {
      const name = this.nextButton.dataset["id"];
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
    const info = sceneInfo(scene);
    // The player's box takes the aspect ratio of the scene (app.css).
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
    this.timeline = [];
    this.current = -1;
    this.panelCount(this.chapterList, "Chapters", "");
    this.ticks.replaceChildren();
    this.readyShown = null;
    this.moment = null;
    this.paintReady(null);
    this.paintTip();
    this.alert.hidden = true;
  }

  /** The rows of the chapters, and their gaps on the seek bar: each chapter is a segment of the
   * bar. A row has the start of its chapter, its title and its length (the next start less its
   * start). */
  chapters(chapters: readonly TimelineChapter[], duration: number): void {
    this.timeline = chapters;
    this.current = -1;
    const items = chapters.map((chapter, index) => {
      const button = this.document.createElement("button");
      button.className = "row";
      const at = this.span("lead at", clock(chapter.start));
      const end = chapters[index + 1]?.start ?? duration;
      const text = this.span("text", "");
      text.append(this.span("title", chapter.title));
      button.append(at, text, this.span("trail", clock(end - chapter.start)));
      button.ariaLabel = `${clock(chapter.start)} ${chapter.title}`;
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

  /** A span with the class `className` and the text `text`. */
  private span(className: string, text: string): HTMLSpanElement {
    const made = this.document.createElement("span");
    made.className = className;
    made.textContent = text;
    return made;
  }

  /** Writes the head of the panel of `list`: its name and `count` ("2 / 7"). */
  private panelCount(list: HTMLElement, name: string, place: string): void {
    const panel = list.closest(".panel");
    if (!panel) return;
    const text = place === "" ? name : `${name} · ${place}`;
    for (const head of panel.querySelectorAll<HTMLElement>(".panel-name, .panel-toggle")) this.writes.text(head, text);
  }

  /** The heads of the panels fold and open their lists (narrow and medium layouts). */
  private wirePanels(): void {
    for (const toggle of this.side.querySelectorAll<HTMLButtonElement>(".panel-toggle")) {
      toggle.addEventListener("click", () => {
        const open = toggle.ariaExpanded !== "true";
        toggle.ariaExpanded = String(open);
        toggle.closest<HTMLElement>(".panel")?.setAttribute("data-open", String(open));
      });
    }
  }

  /** Shows the title of the site in the header. */
  siteTitle(title: string): void {
    this.writes.text(find(this.document, ".site-title", HTMLElement), title);
  }

  /** Shows the chosen video in the title block: "3. Its title", then its sections and "Video 3 of
   * 5"; a list of one video has no number. */
  private paintTitle(): void {
    const at = this.listed.findIndex((video) => video.id === this.selected);
    const video = this.listed[at];
    if (video === undefined) return;
    const many = this.listed.length > 1;
    const place = String(at + 1);
    this.writes.text(this.videoTitle, many ? `${place}. ${video.title}` : video.title);
    const meta = video.sections.map((section) => section.title);
    if (many) meta.push(`Video ${place} of ${String(this.listed.length)}`);
    this.writes.text(this.videoMeta, meta.join(" · "));
  }

  /** Scrolls a list with its own scroll (the side column of the wide layout) to show `row`. The
   * page never scrolls for it. */
  private reveal(row: HTMLElement): void {
    const side = this.side;
    if (side.scrollHeight <= side.clientHeight) return;
    const shown = side.getBoundingClientRect();
    const at = row.getBoundingClientRect();
    if (at.top < shown.top) side.scrollTop -= shown.top - at.top;
    else if (at.bottom > shown.bottom) side.scrollTop += at.bottom - shown.bottom;
  }

  /** The time now, in milliseconds (`performance.now()` of the page). */
  private now(): number {
    return this.document.defaultView?.performance.now() ?? 0;
  }

  /** Shows the controls for `AWAKE_MS`. */
  private wake(): void {
    this.awakeUntil = this.now() + AWAKE_MS;
    this.paintControls();
  }

  /** Shows or hides the controls: they show while the video does not play, while the menu is
   * open, during a drag of the seek bar, while the mouse is over the bar, and for `AWAKE_MS` after
   * the last move, touch or key. (The keyboard focus in them shows them too: app.css.) */
  private paintControls(): void {
    const shown =
      !this.playing ||
      this.settings.ariaExpanded === "true" ||
      this.dragging ||
      this.overBar ||
      this.now() < this.awakeUntil;
    this.writes.attribute(this.box, "data-controls", shown ? "shown" : "hidden");
  }

  /** The kind of input of the player, and the pointers that show the controls. */
  private wireControls(): void {
    const view = this.document.defaultView;
    this.box.dataset["input"] = view?.matchMedia("(hover: none)").matches ? "touch" : "mouse";
    this.box.addEventListener("pointerdown", (event) => {
      this.box.dataset["input"] = inputOf(event);
    });
    // A mouse that moves shows the controls, and over the seek bar its label. The player reads
    // the place of the mouse itself: the first move over hidden controls reaches the stage.
    this.box.addEventListener("pointermove", (event) => {
      if (inputOf(event) === "touch") return;
      this.box.dataset["input"] = "mouse";
      this.wake();
      const bar = this.seekBar.getBoundingClientRect();
      const over = event.clientY >= bar.top && event.clientY <= bar.bottom;
      this.hover = over ? this.shareAt(event.clientX) : null;
      this.paintTip();
    });
    this.box.addEventListener("pointerleave", (event) => {
      if (inputOf(event) === "touch") return;
      this.awakeUntil = 0;
      this.overBar = false;
      this.hover = null;
      this.paintTip();
      this.paintControls();
    });
    const bar = find(this.box, ".controls", HTMLElement);
    bar.addEventListener("pointerenter", (event) => {
      if (inputOf(event) === "touch") return;
      this.overBar = true;
      this.paintControls();
    });
    bar.addEventListener("pointerleave", () => {
      this.overBar = false;
      this.paintControls();
    });
    // A touch on a control keeps the controls for `AWAKE_MS` more.
    for (const part of [bar, find(this.box, ".center", HTMLElement)]) {
      part.addEventListener("pointerdown", (event) => {
        if (inputOf(event) === "touch") this.wake();
      });
    }
  }

  /** The share of the seek bar under `x` (a client coordinate), from 0 to 1, or null. */
  private shareAt(x: number): number | null {
    const box = this.seekBar.getBoundingClientRect();
    return box.width > 0 ? Math.min(Math.max((x - box.left) / box.width, 0), 1) : null;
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
    this.writes.attribute(this.seekBar, "aria-valuetext", seekText(now, duration, moment.readyEnd));
    if (!this.dragging) this.paintBar(duration > 0 ? now / duration : 0);
    this.moment = moment;
    this.paintReady(moment);
    this.paintTip();
    this.writes.text(this.time, time);
    this.writes.attribute(this.main, "data-playback", playback);
    // The name of the play button says what a press does, as its icon shows.
    const press = playback === "playing" || playback === "starting" ? "Pause" : "Play";
    this.writes.attribute(this.playButton, "aria-label", press);
    this.writes.attribute(this.centerPlay, "aria-label", press);
    this.playing = playback === "playing" && !moment.waiting && moment.error === null;
    this.paintControls();
    this.paintCurrent(moment.chapter);
    this.writes.hidden(this.nextButton, playback !== "ended" || this.nextButton.dataset["id"] === undefined);
    this.caption(moment.caption);
  }

  /** Marks the chapter `index` (the one at the position) as the current one, and shows it in the
   * side column. */
  private paintCurrent(index: number): void {
    for (const [at, button] of this.chapterButtons.entries())
      this.writes.attribute(button, "aria-current", at === index ? "true" : null);
    const total = this.chapterButtons.length;
    this.panelCount(this.chapterList, "Chapters", total > 0 ? `${String(index + 1)} / ${String(total)}` : "");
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

  /** Shows the label of the place under the pointer or the finger on the seek bar: its time, its
   * chapter and its state in words ("2:14 · The bundle · Ready"), above the bar and inside it.
   * Hidden when no pointer is on the bar, or before the video has a length. */
  private paintTip(): void {
    const moment = this.moment;
    const at = this.hover;
    if (at === null || !moment || moment.duration <= 0) {
      this.writes.hidden(this.tip, true);
      return;
    }
    const seconds = at * moment.duration;
    const chapter = this.timeline[chapterAt(this.timeline, seconds)]?.title;
    const words = [clock(seconds), chapter, placeState(moment, seconds)];
    this.writes.text(this.tip, words.filter((word) => word !== undefined).join(" · "));
    this.writes.hidden(this.tip, false);
    const half = this.tip.offsetWidth / 2;
    const x = Math.min(Math.max(at * this.track.width, half), Math.max(half, this.track.width - half));
    this.writes.style(this.tip, "left", `${String(Math.round(x))}px`);
  }

  /** Names the video after the chosen one on the "Next" button; none: the button stays hidden. */
  private nextVideo(): void {
    const at = this.listed.findIndex((video) => video.id === this.selected);
    const next = at < 0 ? undefined : this.listed[at + 1];
    if (next === undefined) {
      this.nextButton.removeAttribute("data-id");
      this.writes.hidden(this.nextButton, true);
      return;
    }
    this.nextButton.dataset["id"] = next.id;
    this.nextButton.textContent = `Next: ${String(at + 2)}. ${next.title}`;
  }

  /** The list of the Videos panel. */
  private videoList(): HTMLElement {
    return find(this.videoPanel, ".panel-body > ol", HTMLElement);
  }

  /** Shows or hides the loading state in the Videos panel while the video list is being loaded. */
  listing(loading: boolean): void {
    find(this.videoPanel, ".loading", HTMLElement).hidden = !loading;
    if (loading) {
      this.videoPanel.hidden = false;
      find(this.videoPanel, ".empty", HTMLElement).hidden = true;
      this.videoList().replaceChildren();
    }
  }

  /** The list of videos, in order; a click on one calls `choose` with its name, to play. A click on
   * the chosen video plays it. Each row shows its number (its place in the list, across the
   * sections; the chosen one has a "playing" mark in its place), its title and, under it, its id.
   * The videos of a section come under its heading, and a section in a section is indented a
   * little more. The panel does not show for a list of one video. */
  videos(videos: readonly Video[], choose: (name: string, play: boolean) => void): void {
    find(this.videoPanel, ".loading", HTMLElement).hidden = true;
    find(this.videoPanel, ".empty", HTMLElement).hidden = videos.length > 0;
    this.videoPanel.hidden = videos.length === 1;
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
      if (many) {
        lead.append(this.span("number", `${String(index + 1)}.`));
        lead.insertAdjacentHTML("beforeend", PLAYING_ICON);
      }
      // The name of the row is its number and its title.
      button.ariaLabel = many ? `${String(index + 1)}. ${video.title}` : video.title;
      const text = this.span("text", "");
      text.append(this.span("title", video.title));
      button.append(lead, text);
      if (video.id === this.selected) button.ariaCurrent = "true";
      return button;
    });
    this.select = (button, play) => {
      this.selected = button.dataset["id"] ?? null;
      for (const other of buttons) {
        if (other === button) other.ariaCurrent = "true";
        else other.removeAttribute("aria-current");
      }
      this.playButton.disabled = false;
      this.centerPlay.disabled = false;
      this.jumpBack.disabled = false;
      this.jumpForward.disabled = false;
      this.seekBar.disabled = false;
      this.nextVideo();
      this.paintVideoCount();
      this.paintTitle();
      choose(button.dataset["id"] ?? "", play);
    };
    for (const button of buttons) {
      button.addEventListener("click", () => {
        this.onViewerChoice(button.dataset["id"] ?? "");
        if (button.dataset["id"] === this.selected) this.play();
        else this.select(button, true);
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
    this.paintVideoCount();
    this.paintTitle();
  }

  /** The count of the Videos panel: "3 / 5", with the place of the chosen video. */
  private paintVideoCount(): void {
    const at = this.listed.findIndex((video) => video.id === this.selected);
    const total = String(this.listed.length);
    this.panelCount(this.videoList(), "Videos", at < 0 ? total : `${String(at + 1)} / ${total}`);
  }

  /** Chooses the video `name` of the list, to play or paused at 0:00. */
  pick(name: string, play: boolean): void {
    for (const button of this.videoList().querySelectorAll("button")) {
      if (button instanceof HTMLButtonElement && button.dataset["id"] === name) this.select(button, play);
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
    /** Jumps `seconds` from the position, inside the video. */
    const jump = (seconds: number): void => {
      player.seek(Math.min(Math.max(player.position() + seconds, 0), Number(this.seekBar.max)));
    };
    this.playButton.addEventListener("click", toggle);
    this.centerPlay.addEventListener("click", toggle);
    this.jumpBack.addEventListener("click", () => {
      jump(-JUMP);
    });
    this.jumpForward.addEventListener("click", () => {
      jump(JUMP);
    });
    // A click on the picture plays or pauses. A tap shows the controls when they are hidden, and
    // hides them when they show: a finger has no hover.
    this.stage.addEventListener("click", () => {
      if (this.box.dataset["input"] !== "touch") {
        toggle();
        return;
      }
      if (this.box.dataset["controls"] === "shown") this.awakeUntil = 0;
      else this.awakeUntil = this.now() + AWAKE_MS;
      // A tap that hides them takes the focus out of them too.
      if (this.awakeUntil === 0 && this.document.activeElement instanceof HTMLElement)
        this.document.activeElement.blur();
      this.paintControls();
    });
    // The label follows a finger on the seek bar while it is down. The page seeks for a finger
    // itself, when it goes up.
    this.seekBar.addEventListener("pointerdown", (event) => {
      this.dragging = true;
      if (inputOf(event) !== "touch") return;
      this.touching = true;
      this.hover = this.shareAt(event.clientX);
      this.paintBar(this.hover ?? 0);
      this.paintTip();
    });
    this.seekBar.addEventListener("pointermove", (event) => {
      if (!this.touching) return;
      this.hover = this.shareAt(event.clientX);
      this.paintBar(this.hover ?? 0);
      this.paintTip();
    });
    this.seekBar.addEventListener("pointerup", (event) => {
      if (!this.touching) return;
      this.touching = false;
      const at = this.shareAt(event.clientX) ?? 0;
      this.hover = null;
      this.paintTip();
      player.seek(at * Number(this.seekBar.max));
    });
    this.seekBar.addEventListener("pointercancel", () => {
      this.touching = false;
      this.hover = null;
      this.paintTip();
    });
    // The page seeks for a finger itself: the slider of the browser does not move under it.
    this.seekBar.addEventListener(
      "touchstart",
      (event) => {
        event.preventDefault();
      },
      { passive: false },
    );
    this.document.addEventListener("pointerup", () => {
      this.dragging = false;
    });
    this.wireKeys(player, jump);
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
      this.showCaptions(this.captions.ariaPressed === "false");
    });
    this.volume.addEventListener("input", () => {
      this.mute.ariaPressed = "false";
      loudness();
    });
    // A browser that does not allow full screen (an iPhone) has no button. In a click, a request
    // that it allows does not fail. At its start, a phone held upright is asked to turn
    // (fill-screen.ts).
    this.fullscreen.hidden = !this.document.fullscreenEnabled;
    this.fullscreen.addEventListener("click", () => {
      this.toggleFullscreen();
    });
    loudness();
  }

  /** Starts or ends full screen. */
  private toggleFullscreen(): void {
    if (this.document.fullscreenElement) {
      void this.document.exitFullscreen();
      return;
    }
    const view = this.document.defaultView;
    void this.box.requestFullscreen().then(async () => {
      if (view)
        await fillScreen(view, (text) => {
          this.toast(text, TURN_MS);
        });
    });
  }

  /** The shortcut keys, when the focus is not in a control, the menu or a dialog: Space or K plays
   * or pauses, Left and Right jump 10 s, F is full screen, M is mute and C is captions. A key shows
   * the controls for `AWAKE_MS`. */
  private wireKeys(player: Player, jump: (seconds: number) => void): void {
    const actions: Record<string, () => void> = {
      " ": () => {
        player.toggle();
      },
      k: () => {
        player.toggle();
      },
      arrowleft: () => {
        jump(-JUMP);
      },
      arrowright: () => {
        jump(JUMP);
      },
      f: () => {
        if (!this.fullscreen.hidden) this.toggleFullscreen();
      },
      m: () => {
        this.mute.click();
      },
      c: () => {
        this.captions.click();
      },
    };
    this.document.addEventListener("keydown", (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
      const target = event.target;
      if (target instanceof Element && target.closest("button, input, select, textarea, a, [role=menu], dialog"))
        return;
      const action = actions[event.key.toLowerCase()];
      if (!action || this.playButton.disabled) return;
      event.preventDefault();
      action();
      this.wake();
    });
  }
}
