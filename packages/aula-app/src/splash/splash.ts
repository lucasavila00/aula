// The loading splash of the page (markup.ts is its HTML, which the build writes into
// `index.html`): the page tells it what loads, and it shows the rows, the line above them and the
// bar (model.ts). It ends when the first video is drawn, or when the load failed and the page
// shows why. A page with no splash markup (a document that did not come from the build) has none:
// every call does nothing.

import {
  type EnginePhase,
  progress,
  type Row,
  type SplashState,
  START,
  status,
  rows,
  withEngine,
  withVideos,
  withVoice,
  type VoicePhase,
} from "./model.ts";
import { uiStrings, type UiStrings } from "@beff/aula-video";

export class Splash {
  private state: SplashState = START;
  private readonly root: HTMLElement | null | undefined;
  private readonly strings: UiStrings;
  private ended = false;

  constructor(document: Document, strings: UiStrings = uiStrings("en")) {
    this.root = document.getElementById("splash");
    this.strings = strings;
  }

  /** The page's script started: the splash is the page's now. */
  start(): void {
    this.root?.setAttribute("data-live", "");
    this.state = { ...this.state, app: true };
    this.draw();
  }

  /** The engine row reaches `phase`. */
  engine(phase: EnginePhase): void {
    this.state = withEngine(this.state, phase);
    this.draw();
  }

  /** The page has the list of `count` videos. */
  videos(count: number): void {
    this.state = withVideos(this.state, count);
    this.draw();
  }

  /** The voice row reaches `phase`; `received` of `total` bytes (null: unknown) of its weight file
   * arrived. */
  voice(phase: VoicePhase, received = 0, total: number | null | undefined = null): void {
    this.state = withVoice(this.state, phase, received, total);
    this.draw();
  }

  /** The first video is drawn, or the load failed and the page shows why: the splash fades out. */
  end(): void {
    if (this.ended || !this.root) return;
    this.ended = true;
    this.root.style.setProperty("--splash-progress", "1");
    this.root.setAttribute("data-state", "done");
  }

  private draw(): void {
    const root = this.root;
    if (!root || this.ended) return;
    const text = status(this.state, this.strings);
    const line = root.querySelector(".splash-status");
    if (line && line.textContent !== text) line.textContent = text;
    root.style.setProperty("--splash-progress", String(progress(this.state)));
    for (const row of rows(this.state, this.strings)) this.drawRow(root, row);
  }

  private drawRow(root: HTMLElement, row: Row): void {
    const element = root.querySelector(`li[data-stage="${row.name}"]`);
    if (!element) return;
    if (element.getAttribute("data-mode") !== row.mode) element.setAttribute("data-mode", row.mode);
    const detail = element.querySelector(".splash-detail");
    if (detail && detail.textContent !== row.detail) detail.textContent = row.detail;
  }
}
