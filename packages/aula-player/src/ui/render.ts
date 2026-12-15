// The render of the UI state (#1049) for the player island: `render` writes the DOM from the
// whole state, and `listen` turns the DOM events into `UiEvent`s. It writes each attribute and
// text through `Writes`, so a write that changes nothing costs nothing. It writes ARIA with
// `setAttribute`. The settings menu, the dialog of the voices and the Info dialog are React
// (src/pages/settings.tsx, #1281), in a portal in the player box: this file keeps the bar, the
// captions button, the caption line, the banner, the toast, the context menu and the controls
// over the picture.

import { NARRATORS } from "@beff/aula";

import type { Writes } from "../writes.ts";
import { fill, type UiStrings } from "aula-site";
import {
  banner,
  controlsShown,
  type Input,
  isShortcut,
  JUMP,
  pageColors,
  pageMode,
  setting,
  type UiEvent,
  type UiState,
} from "./state.ts";

/** The elements of the page that the UI writes and listens to. */
export interface UiDom {
  /** The player: it goes into full screen. Its `data-controls` shows or hides the controls over
   * the picture, and its `data-input` is the kind of the last pointer (app.css). */
  player: HTMLElement;
  /** The picture, the control bar and its seek bar. */
  stage: HTMLElement;
  bar: HTMLElement;
  seek: HTMLInputElement;
  /** The center buttons of touch: play or pause, back 10 s and forward 10 s. */
  center: HTMLElement;
  centerPlay: HTMLButtonElement;
  back: HTMLButtonElement;
  forward: HTMLButtonElement;
  /** The captions button. */
  captions: HTMLButtonElement;
  /** The mute button, the volume slider and the full screen button. */
  mute: HTMLButtonElement;
  volume: HTMLInputElement;
  fullscreen: HTMLButtonElement;
  /** The settings button. Its menu is React (src/pages/settings.tsx). */
  settings: HTMLButtonElement;
  /** The caption line on the stage. */
  captionLine: HTMLElement;
  /** The player's own context menu, and its one item: "Info". */
  context: HTMLElement;
  contextInfo: HTMLButtonElement;
  /** The banner of a picked voice that is not the voice that the video recommends (#1038), and the
   * notice of a slow voice (#1394). */
  banner: { box: HTMLElement; text: HTMLElement; use: HTMLButtonElement; keep: HTMLButtonElement };
  /** The toast of a voice that did not load, and the "Cancel" of the load of a voice. */
  toast: HTMLElement;
  cancel: HTMLButtonElement;
}

/** The element `selector` in `root`, of the kind `kind`; a missing element is an error. The one
 * copy (#1270): `view.ts` uses it too. */
export const find = <T extends Element>(root: ParentNode, selector: string, kind: new () => T): T => {
  const found = root.querySelector(selector);
  if (!(found instanceof kind)) throw new Error(`the page has no ${selector}`);
  return found;
};

/** The elements of the UI in `root` (the markup of markup.ts). */
export function uiDom(root: ParentNode): UiDom {
  const player = find(root, ".player", HTMLElement);
  const center = find(player, ".center", HTMLElement);
  const box = find(player, ".recommend", HTMLElement);
  const context = find(player, ".context-menu", HTMLElement);
  return {
    player,
    stage: find(player, ".stage", HTMLElement),
    bar: find(player, ".controls", HTMLElement),
    seek: find(player, ".controls .seek", HTMLInputElement),
    center,
    centerPlay: find(center, ".center-play", HTMLButtonElement),
    back: find(center, ".back10", HTMLButtonElement),
    forward: find(center, ".forward10", HTMLButtonElement),
    captions: find(player, ".controls .captions", HTMLButtonElement),
    mute: find(player, ".controls .mute", HTMLButtonElement),
    volume: find(player, ".controls .volume", HTMLInputElement),
    fullscreen: find(player, ".controls .fullscreen", HTMLButtonElement),
    settings: find(player, ".controls .settings-button", HTMLButtonElement),
    captionLine: find(player, ".stage .caption", HTMLElement),
    context,
    contextInfo: find(context, "[role=menuitem]", HTMLButtonElement),
    banner: {
      box,
      text: find(box, ".recommend-text", HTMLElement),
      use: find(box, ".recommend-use", HTMLButtonElement),
      keep: find(box, ".recommend-keep", HTMLButtonElement),
    },
    toast: find(player, ".voice-toast", HTMLElement),
    cancel: find(player, ".voice-cancel", HTMLButtonElement),
  };
}

/** The banner that shows, as its kind and its voices: the text changes only when the banner does,
 * so that a screen reader reads it one time. */
const bannered = new WeakMap<HTMLElement, string>();

/** The banner: the notice of a slow voice (#1394), or the banner of a picked voice that is not the
 * voice that the video recommends (#1038), with the names of both voices; null hides it. */
function paintBanner(writes: Writes, dom: UiDom["banner"], shown: ReturnType<typeof banner>, strings: UiStrings): void {
  writes.hidden(dom.box, shown == null);
  if (shown == null) return;
  writes.attribute(dom.box, "data-kind", shown.kind);
  writes.attribute(dom.box, "aria-label", shown.kind === "slow" ? strings.slow.label : null);
  const key = shown.kind === "slow" ? `slow ${shown.voice}` : `recommend ${shown.recommended} ${shown.picked}`;
  if (bannered.get(dom.box) === key) return;
  bannered.set(dom.box, key);
  if (shown.kind === "slow") {
    const aula = NARRATORS["aula/aula"].name;
    const name = NARRATORS[shown.voice].name;
    dom.text.replaceChildren(fill(strings.slow.text, { name, aula }));
    writes.text(dom.use, fill(strings.banner.use, { name: aula }));
    writes.text(dom.keep, fill(strings.banner.keep, { name }));
    return;
  }
  const recommended = NARRATORS[shown.recommended].name;
  const picked = NARRATORS[shown.picked].name;
  const name = (word: string): HTMLElement => {
    const strong = dom.box.ownerDocument.createElement("strong");
    strong.textContent = word;
    return strong;
  };
  dom.text.replaceChildren(
    strings.banner.before,
    name(recommended),
    strings.banner.middle,
    name(picked),
    strings.banner.end,
  );
  writes.text(dom.use, fill(strings.banner.use, { name: recommended }));
  writes.text(dom.keep, fill(strings.banner.keep, { name: picked }));
}

/** Writes the DOM of `dom` from `state`: the settings button (expanded while the menu is open,
 * which React shows), the mode and colours of the page, the captions button, the size and
 * the colours of the caption line, the mute button and the volume slider, the context
 * menu at its point, the banner and the toast, and the controls over the picture. */
export function render(dom: UiDom, state: UiState, writes: Writes, strings: UiStrings): void {
  writes.attribute(dom.settings, "aria-expanded", String(state.menu.open));
  const root = dom.player.ownerDocument.documentElement;
  writes.attribute(root, "data-mode", pageMode(state));
  // The colours of the theme of the video (#1157): the accent of the page in its mode, and the
  // player box in the background of the picture, which does not change with the mode. Before the
  // build loads a video, `PAGE_TOKENS` (aula-engine) has them; a write of "" restores it.
  const colors = pageColors(state);
  writes.style(root, "--aula-accent", colors?.accent ?? "");
  writes.style(dom.player, "--aula-stage", colors?.stage ?? "");
  const { on, size } = setting(state, "captions");
  writes.attribute(dom.captions, "aria-pressed", String(on));
  writes.attribute(dom.captionLine, "data-size", size);
  writes.attribute(dom.captionLine, "data-colors", setting(state, "captionColors"));
  writes.attribute(dom.mute, "aria-pressed", String(state.muted));
  writes.value(dom.volume, String(state.volume));
  // The context menu at the point of the click; app.css keeps it in the player.
  writes.hidden(dom.context, state.context == null);
  if (state.context != null) {
    writes.style(dom.context, "--aula-context-x", `${String(state.context.x)}px`);
    writes.style(dom.context, "--aula-context-y", `${String(state.context.y)}px`);
  }
  paintBanner(writes, dom.banner, banner(state), strings);
  writes.text(dom.toast, state.toast?.text ?? "");
  paintControls(dom, state, writes);
}

/** The controls over the picture: shown or hidden (one attribute, written only when it changes, so
 * a move of the mouse writes nothing), the kind of the input, the center buttons and the full
 * screen button. The tabs and the playlist box are in the side column (src/pages/side.tsx). */
function paintControls(dom: UiDom, state: UiState, writes: Writes): void {
  writes.attribute(dom.player, "data-controls", controlsShown(state) ? "shown" : "hidden");
  writes.attribute(dom.player, "data-input", state.controls.input);
  for (const button of [dom.centerPlay, dom.back, dom.forward])
    writes.attribute(button, "disabled", state.chosen ? null : "");
  // A browser that does not allow full screen (an iPhone) has no button.
  writes.hidden(dom.fullscreen, !state.canFullscreen);
}

/** The kind of the input of `event`: a pen is a mouse. */
const inputOf = (event: PointerEvent): Input => (event.pointerType === "touch" ? "touch" : "mouse");

/** True when `target` is in a control, a field, the menu or a dialog: there a key is its own, not
 * a shortcut. */
const ownsKeys = (target: EventTarget | null | undefined): boolean =>
  target instanceof Element && target.closest("button, input, select, textarea, a, [role=menu], dialog") != null;

/** Sends a `UiEvent` for each event of the viewer on `dom`; `now` is the time of the page's clock,
 * in milliseconds. The settings menu and its dialogs send their events from React
 * (src/pages/settings.tsx). A shortcut key does not do its default action. */
export function listen(dom: UiDom, send: (event: UiEvent) => void, now: () => number): void {
  const document = dom.player.ownerDocument;
  listenControls(dom, send, now);
  dom.captions.addEventListener("click", () => {
    send({ type: "captions click" });
  });
  dom.mute.addEventListener("click", () => {
    send({ type: "mute click" });
  });
  dom.volume.addEventListener("input", () => {
    send({ type: "volume", value: Number(dom.volume.value) });
  });
  dom.fullscreen.addEventListener("click", () => {
    send({ type: "fullscreen click" });
  });
  dom.settings.addEventListener("click", () => {
    send({ type: "settings click" });
  });
  dom.settings.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    send({ type: "settings key", key: event.key });
  });
  document.addEventListener("click", (event) => {
    // The menu is React, in a portal in the player: it is the `.settings-menu` of the player.
    const menu = dom.player.querySelector(".settings-menu");
    if (
      event.target instanceof Node &&
      !(menu?.contains(event.target) ?? false) &&
      !dom.settings.contains(event.target)
    )
      send({ type: "outside click" });
  });
  // A right-click or a long press on the player opens its own context menu in place of the
  // browser's; in a dialog and on a link it is the browser's (to copy a text or a link, or to open
  // the link in a new window).
  dom.player.addEventListener("contextmenu", (event) => {
    if (event.target instanceof Element && event.target.closest("dialog, a") != null) return;
    event.preventDefault();
    const box = dom.player.getBoundingClientRect();
    send({ type: "context menu", x: event.clientX - box.left, y: event.clientY - box.top });
  });
  dom.contextInfo.addEventListener("click", () => {
    send({ type: "info click" });
  });
  dom.context.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    send({ type: "context closed" });
  });
  dom.banner.use.addEventListener("click", () => {
    send({ type: "banner use click" });
  });
  dom.banner.keep.addEventListener("click", () => {
    send({ type: "banner keep click" });
  });
  dom.cancel.addEventListener("click", () => {
    send({ type: "cancel click" });
  });
}

/** The events of the controls over the picture (#1039): the pointers, the clicks and the taps, the
 * center buttons, the drag of the seek bar, the keyboard focus, the shortcut keys and the heads of
 * the panels. */
function listenControls(dom: UiDom, send: (event: UiEvent) => void, now: () => number): void {
  const document = dom.player.ownerDocument;
  const controls = (target: EventTarget | null | undefined): boolean =>
    target instanceof Node && (dom.bar.contains(target) || dom.center.contains(target));
  dom.player.addEventListener("pointerdown", (event) => {
    send({ type: "pointer down", input: inputOf(event), control: controls(event.target), at: now() });
  });
  // A finger sends no move and no leave: only a mouse shows the controls by a move.
  dom.player.addEventListener("pointermove", (event) => {
    if (inputOf(event) === "mouse") send({ type: "mouse move", at: now() });
  });
  dom.player.addEventListener("pointerleave", (event) => {
    if (inputOf(event) === "mouse") send({ type: "mouse leave" });
  });
  dom.bar.addEventListener("pointerenter", (event) => {
    if (inputOf(event) === "mouse") send({ type: "bar hover", over: true });
  });
  dom.bar.addEventListener("pointerleave", (event) => {
    if (inputOf(event) === "mouse") send({ type: "bar hover", over: false });
  });
  // A click on a button of the picture ("Cancel" of the load of a voice) is that button's own.
  dom.stage.addEventListener("click", (event) => {
    if (event.target instanceof Element && event.target.closest("button") != null) return;
    send({ type: "stage click", at: now() });
  });
  dom.seek.addEventListener("pointerdown", () => {
    send({ type: "drag", on: true });
  });
  document.addEventListener("pointerup", () => {
    send({ type: "drag", on: false });
  });
  dom.player.addEventListener("focusin", (event) => {
    const { target } = event;
    send({ type: "focus", visible: controls(target) && target instanceof Element && target.matches(":focus-visible") });
  });
  dom.player.addEventListener("focusout", (event) => {
    if (!controls(event.relatedTarget)) send({ type: "focus", visible: false });
  });
  dom.centerPlay.addEventListener("click", () => {
    send({ type: "center play click" });
  });
  dom.back.addEventListener("click", () => {
    send({ type: "jump click", seconds: -JUMP });
  });
  dom.forward.addEventListener("click", () => {
    send({ type: "jump click", seconds: JUMP });
  });
  // The shortcut keys of the player work in its view only: another view (the article) hides it.
  document.addEventListener("keydown", (event) => {
    if (dom.player.hidden || event.ctrlKey || event.metaKey || event.altKey || ownsKeys(event.target)) return;
    const key = event.key.toLowerCase();
    if (!isShortcut(key)) return;
    event.preventDefault();
    send({ type: "shortcut", key, at: now() });
  });
}
