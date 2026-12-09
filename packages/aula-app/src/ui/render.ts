// The render of the UI state (#1049): `render` writes the DOM from the whole state, and `listen`
// turns the DOM events into `UiEvent`s. It writes each attribute and text through `Writes`, so a
// write that changes nothing costs nothing. It writes ARIA with `setAttribute`.

import type { Writes } from "../writes.ts";
import {
  type ItemId,
  isItem,
  ITEMS,
  MENU_KEYS,
  type MenuKey,
  type Panel,
  type UiEvent,
  type UiState,
} from "./state.ts";

/** The elements of the page that the UI writes and listens to. */
export interface UiDom {
  /** The player: it goes into full screen. */
  player: HTMLElement;
  /** The captions button. */
  captions: HTMLButtonElement;
  /** The mute button, the volume slider and the full screen button. */
  mute: HTMLButtonElement;
  volume: HTMLInputElement;
  fullscreen: HTMLButtonElement;
  /** The settings button, and its menu. */
  settings: HTMLButtonElement;
  menu: HTMLElement;
  /** The panels of the menu. */
  panels: ReadonlyMap<Panel, HTMLElement>;
  /** The items of the menu, by their `data-item`. */
  items: ReadonlyMap<ItemId, HTMLElement>;
  /** The caption line on the stage. */
  captionLine: HTMLElement;
}

/** The name of the menu with each panel. */
const PANEL_NAMES: Record<Panel, string> = { main: "Settings", captions: "Captions" };

/** The element `selector` in `root`, of the kind `kind`; a missing element is an error. */
const find = <T extends Element>(root: ParentNode, selector: string, kind: new () => T): T => {
  const found = root.querySelector(selector);
  if (!(found instanceof kind)) throw new Error(`the page has no ${selector}`);
  return found;
};

/** The elements of the UI in the player `player` (the markup of markup.ts). */
export function uiDom(player: HTMLElement): UiDom {
  const menu = find(player, ".settings-menu", HTMLElement);
  const panels: Panel[] = ["main", "captions"];
  return {
    player,
    captions: find(player, ".controls .captions", HTMLButtonElement),
    mute: find(player, ".controls .mute", HTMLButtonElement),
    volume: find(player, ".controls .volume", HTMLInputElement),
    fullscreen: find(player, ".controls .fullscreen", HTMLButtonElement),
    settings: find(player, ".controls .settings-button", HTMLButtonElement),
    menu,
    panels: new Map(panels.map((panel) => [panel, find(menu, `[data-panel=${panel}]`, HTMLElement)])),
    items: new Map(ITEMS.map((item) => [item, find(menu, `[data-item="${item}"]`, HTMLElement)])),
    captionLine: find(player, ".stage .caption", HTMLElement),
  };
}

/** True or false when the item `item` is a radio item of the Captions submenu and is checked in
 * `state`; null for the other items. */
const checked = ({ captions }: UiState, item: ItemId): boolean | null => {
  if (item === "show:on") return captions.on;
  if (item === "show:off") return !captions.on;
  if (item.startsWith("size:")) return item === `size:${captions.size}`;
  return null;
};

/** Shows `value` in the row `row` of the main panel of the menu. The row is one line: a value that
 * is too long ends with "…" (app.css), so the full text is the name of the row and its tooltip:
 * "Narrator: Auto · aula-voice". */
export function rowValue(writes: Writes, row: HTMLElement, value: string): void {
  const name = row.querySelector(".name")?.textContent ?? "";
  writes.text(find(row, ".value", HTMLElement), value);
  writes.attribute(row, "aria-label", `${name}: ${value}`);
  writes.attribute(row, "title", `${name}: ${value}`);
}

/** The item of `dom`. */
const item = (dom: UiDom, id: ItemId): HTMLElement => {
  const found = dom.items.get(id);
  if (!found) throw new Error(`the page has no [data-item="${id}"]`);
  return found;
};

/** Writes the DOM of `dom` from `state`: the settings button and the panel of the menu that shows
 * (the main panel while the menu is closed, so that the next open shows it), the Narrator row, the
 * captions button, the checked items of the Captions submenu, the value of the Captions row ("On ·
 * Medium" or "Off"), the size of the caption line, the mute button and the volume slider. The menu
 * is always laid out: it opens and closes with its visibility (app.css), so the stage needs no
 * layout. */
export function render(dom: UiDom, state: UiState, writes: Writes): void {
  const { menu } = state;
  const panel = menu.open ? menu.panel : "main";
  writes.attribute(dom.settings, "aria-expanded", String(menu.open));
  writes.attribute(dom.menu, "aria-label", PANEL_NAMES[panel]);
  for (const [id, element] of dom.panels) writes.hidden(element, id !== panel);
  writes.hidden(item(dom, "narrator"), state.voices.runnable.length < 2);
  const { on, size } = state.captions;
  writes.attribute(dom.captions, "aria-pressed", String(on));
  for (const [id, element] of dom.items) {
    const value = checked(state, id);
    if (value !== null) writes.attribute(element, "aria-checked", String(value));
  }
  rowValue(writes, item(dom, "captions"), on ? `On · ${size.charAt(0).toUpperCase()}${size.slice(1)}` : "Off");
  writes.attribute(dom.captionLine, "data-size", size);
  writes.attribute(dom.mute, "aria-pressed", String(state.muted));
  writes.value(dom.volume, String(state.volume));
}

/** True when `key` is a key of the open menu that the state handles. */
const isMenuKey = (key: string): key is MenuKey => MENU_KEYS.some((known) => known === key);

/** The id of the item `element` is in, or null. */
const itemOf = (element: Element | null): ItemId | null => {
  const id = element?.closest("[data-item]")?.getAttribute("data-item") ?? null;
  if (id === null) return null;
  if (!isItem(id)) throw new Error(`the menu has an item that the UI does not know: ${id}`);
  return id;
};

/** Sends a `UiEvent` for each event of the viewer on `dom`. A key of the menu that the state
 * handles does not do its default action (a scroll of the page), apart from Tab, which moves the
 * focus out of the menu. */
export function listen(dom: UiDom, send: (event: UiEvent) => void): void {
  const document = dom.player.ownerDocument;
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
  dom.menu.addEventListener("click", (event) => {
    const id = itemOf(event.target instanceof Element ? event.target : null);
    if (id !== null) send({ type: "menu click", item: id });
  });
  dom.menu.addEventListener("keydown", (event) => {
    const { key } = event;
    if (!isMenuKey(key)) return;
    if (key !== "Tab") event.preventDefault();
    const focused = document.activeElement;
    send({ type: "menu key", key, at: focused && dom.menu.contains(focused) ? itemOf(focused) : null });
  });
  document.addEventListener("click", (event) => {
    if (event.target instanceof Node && !dom.menu.contains(event.target) && !dom.settings.contains(event.target))
      send({ type: "outside click" });
  });
}
