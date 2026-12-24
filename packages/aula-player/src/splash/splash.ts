// The loading splash of the page (markup.ts is its HTML, which the build writes into
// `index.html`): the page tells it what loads, and it shows the rows, the line above them and the
// bar (`rows`, `status` and `progress` of ./model.ts). It ends when the first video is drawn, or
// when the load failed and the page shows why. A page with no splash markup (a document that did not come from the build) has none:
// every call does nothing.

import type { Capabilities } from "@beff/diy";
import { once, type RunStorageCapability } from "aula-engine";
import { type UiStrings, uiStrings } from "../ui-catalog/index.ts";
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

import type { DocumentCapability } from "../capabilities.ts";
import { pageLanguage } from "../page-data.ts";

/** The splash of the page's document, in the language of the repository, made on its first use. It is
 * in the page's HTML and stays: it shows the load of the page. */
export const getSplashMemoized = (capabilities: Capabilities<DocumentCapability | RunStorageCapability>): Splash =>
  once(capabilities, "splash", () => new Splash(capabilities.document, uiStrings(pageLanguage(capabilities))));

export class Splash {
  private state: SplashState = START;
  private readonly root: HTMLElement | null | undefined;
  private readonly strings: UiStrings;
  private ended = false;

  constructor(document: Document, strings: UiStrings) {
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
  voice(phase: VoicePhase, received: number, total: number | null | undefined): void {
    this.state = withVoice(this.state, phase, received, total);
    this.draw();
  }

  /** An error stopped the page: the splash says it until the error screen takes the place of the page. */
  fail(): void {
    this.root?.setAttribute("data-failed", "");
  }

  /** The first video is drawn, or the load failed and the page shows why: the splash fades out. */
  end(): void {
    if (this.ended || !this.root) return;
    this.ended = true;
    endSplash(this.root);
  }

  private draw(): void {
    if (!this.root || this.ended) return;
    paintSplash(this.root, this.state, this.strings);
  }
}

/** Paints `state` into the splash `root` (`#splash` with the markup of markup.ts): the line above
 * the rows, the bar and each row. It reads no clock and keeps no state, so the page and a frozen
 * story of one state (packages/aula-storybook) paint the same DOM. */
export function paintSplash(root: HTMLElement, state: SplashState, strings: UiStrings): void {
  const text = status(state, strings);
  const line = root.querySelector(".splash-status");
  if (line && line.textContent !== text) line.textContent = text;
  root.style.setProperty("--splash-progress", String(progress(state)));
  for (const row of rows(state, strings)) paintRow(root, row);
}

/** Ends the splash `root`: a full bar, and it fades out (`data-state="done"`). */
export function endSplash(root: HTMLElement): void {
  root.style.setProperty("--splash-progress", "1");
  root.setAttribute("data-state", "done");
}

function paintRow(root: HTMLElement, row: Row): void {
  const element = root.querySelector(`li[data-stage="${row.name}"]`);
  if (!element) return;
  if (element.getAttribute("data-mode") !== row.mode) element.setAttribute("data-mode", row.mode);
  const detail = element.querySelector(".splash-detail");
  if (detail && detail.textContent !== row.detail) detail.textContent = row.detail;
}
