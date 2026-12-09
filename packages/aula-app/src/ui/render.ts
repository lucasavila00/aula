// The render of the UI state (#1049): `render` writes the DOM from the whole state, and `listen`
// turns the DOM events into `UiEvent`s. It writes each attribute and text through `Writes`, so a
// write that changes nothing costs nothing. It writes ARIA with `setAttribute`.

import type { Writes } from "../writes.ts";
import { type ItemId, isItem, ITEMS, type UiEvent, type UiState } from "./state.ts";

/** The elements of the page that the UI writes and listens to. */
export interface UiDom {
  /** The captions button. */
  captions: HTMLButtonElement;
  /** The settings menu. */
  menu: HTMLElement;
  /** The Captions row of the main panel of the menu. */
  captionRow: HTMLElement;
  /** The items of the menu, by their `data-item`. */
  items: ReadonlyMap<ItemId, HTMLElement>;
  /** The caption line on the stage. */
  captionLine: HTMLElement;
}

/** The element `selector` in `root`, of the kind `kind`; a missing element is an error. */
const find = <T extends Element>(root: ParentNode, selector: string, kind: new () => T): T => {
  const found = root.querySelector(selector);
  if (!(found instanceof kind)) throw new Error(`the page has no ${selector}`);
  return found;
};

/** The elements of the UI in the player `player` (the markup of markup.ts). */
export function uiDom(player: ParentNode): UiDom {
  const menu = find(player, ".settings-menu", HTMLElement);
  return {
    captions: find(player, ".controls .captions", HTMLButtonElement),
    menu,
    captionRow: find(menu, "[data-open=captions]", HTMLElement),
    items: new Map(ITEMS.map((item) => [item, find(menu, `[data-item="${item}"]`, HTMLElement)])),
    captionLine: find(player, ".stage .caption", HTMLElement),
  };
}

/** True when the item `item` is checked in `state`. */
const checked = ({ captions }: UiState, item: ItemId): boolean =>
  item === "show:on" ? captions.on : item === "show:off" ? !captions.on : item === `size:${captions.size}`;

/** Shows `value` in the row `row` of the main panel of the menu. The row is one line: a value that
 * is too long ends with "…" (app.css), so the full text is the name of the row and its tooltip:
 * "Narrator: Auto · aula-voice". */
export function rowValue(writes: Writes, row: HTMLElement, value: string): void {
  const name = row.querySelector(".name")?.textContent ?? "";
  writes.text(find(row, ".value", HTMLElement), value);
  writes.attribute(row, "aria-label", `${name}: ${value}`);
  writes.attribute(row, "title", `${name}: ${value}`);
}

/** Writes the DOM of `dom` from `state`: the captions button, the checked items of the Captions
 * submenu, the value of the Captions row ("On · Medium" or "Off") and the size of the caption
 * line. */
export function render(dom: UiDom, state: UiState, writes: Writes): void {
  const { on, size } = state.captions;
  writes.attribute(dom.captions, "aria-pressed", String(on));
  for (const [item, element] of dom.items) writes.attribute(element, "aria-checked", String(checked(state, item)));
  rowValue(writes, dom.captionRow, on ? `On · ${size.charAt(0).toUpperCase()}${size.slice(1)}` : "Off");
  writes.attribute(dom.captionLine, "data-size", size);
}

/** Sends a `UiEvent` for each event of the viewer on `dom`. */
export function listen(dom: UiDom, send: (event: UiEvent) => void): void {
  dom.captions.addEventListener("click", () => {
    send({ type: "captions click" });
  });
  dom.menu.addEventListener("click", (event) => {
    const item = event.target instanceof Element ? event.target.closest("[data-item]") : null;
    if (item === null) return;
    const id = item.getAttribute("data-item") ?? "";
    if (!isItem(id)) throw new Error(`the menu has an item that the UI does not know: ${id}`);
    send({ type: "menu click", item: id });
  });
}
