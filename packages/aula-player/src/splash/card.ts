// The loading card of a page whose browser speaks (card-markup.ts is its HTML): the page tells it what loads, and it shows
// the rows, the line above them and the bar (`rows`, `status` and `progress` of ./model.ts). Only the code of a dynamic
// page (src/narrator/live-voices.ts) imports it: a prebuilt page has no card.

import type { Capabilities } from "@beff/diy";
import { once, type RunStorageCapability } from "aula-engine";

import type { DocumentCapability } from "../capabilities.ts";
import { pageLanguage } from "../page-data.ts";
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

/** The card of the page's document, in the language of the repository, made on its first use. The page's script runs then:
 * the row of the app is done. */
export const getCardMemoized = (capabilities: Capabilities<DocumentCapability | RunStorageCapability>): Card =>
  once(
    capabilities,
    "loading-card",
    () => new Card(capabilities.document.getElementById("splash"), uiStrings(pageLanguage(capabilities))),
  );

export class Card {
  private state: SplashState = { ...START, app: true };
  private readonly root: HTMLElement | null | undefined;
  private readonly strings: UiStrings;

  constructor(root: HTMLElement | null | undefined, strings: UiStrings) {
    this.root = root;
    this.strings = strings;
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

  private draw(): void {
    if (this.root == null || this.root.getAttribute("data-state") === "done") return;
    paintCard(this.root, this.state, this.strings);
  }
}

/** Paints `state` into the card `root` (`#splash` with the markup of card-markup.ts): the line above
 * the rows, the bar and each row. It reads no clock and keeps no state, so the page and a frozen
 * story of one state (packages/aula-storybook) paint the same DOM. */
export function paintCard(root: HTMLElement, state: SplashState, strings: UiStrings): void {
  const text = status(state, strings);
  const line = root.querySelector(".splash-status");
  if (line && line.textContent !== text) line.textContent = text;
  root.style.setProperty("--splash-progress", String(progress(state)));
  for (const row of rows(state, strings)) paintRow(root, row);
}

function paintRow(root: HTMLElement, row: Row): void {
  const element = root.querySelector(`li[data-stage="${row.name}"]`);
  if (!element) return;
  if (element.getAttribute("data-mode") !== row.mode) element.setAttribute("data-mode", row.mode);
  const detail = element.querySelector(".splash-detail");
  if (detail && detail.textContent !== row.detail) detail.textContent = row.detail;
}
