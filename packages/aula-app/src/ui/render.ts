// The render of the UI state (#1049): `render` writes the DOM from the whole state, and `listen`
// turns the DOM events into `UiEvent`s. It writes each attribute and text through `Writes`, so a
// write that changes nothing costs nothing. It writes ARIA with `setAttribute`.

import { NARRATORS, type Voice, voices } from "@beff/aula-core";

import type { Writes } from "../writes.ts";
import { banner, type ItemId, isItem, ITEMS, type UiEvent, type UiState } from "./state.ts";

/** The elements of the page that the UI writes and listens to. */
export interface UiDom {
  /** The captions button. */
  captions: HTMLButtonElement;
  /** The settings button, and its menu. */
  settings: HTMLButtonElement;
  menu: HTMLElement;
  /** The Captions and Narrator rows of the main panel of the menu. */
  captionRow: HTMLElement;
  narratorRow: HTMLElement;
  /** The items of the menu, by their `data-item`. */
  items: ReadonlyMap<ItemId, HTMLElement>;
  /** The caption line on the stage. */
  captionLine: HTMLElement;
  /** The dialog of the voices, and its list of voices. */
  dialog: HTMLDialogElement;
  voiceList: HTMLElement;
  /** The banner of a picked voice that is not the voice that the video recommends (#1038). */
  banner: { box: HTMLElement; text: HTMLElement; use: HTMLButtonElement; keep: HTMLButtonElement };
  /** The toast of a voice that did not load, and the "Cancel" of the load of a voice. */
  toast: HTMLElement;
  cancel: HTMLButtonElement;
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
  const box = find(player, ".recommend", HTMLElement);
  const dialog = find(player, "dialog.voices", HTMLDialogElement);
  return {
    captions: find(player, ".controls .captions", HTMLButtonElement),
    settings: find(player, ".settings-button", HTMLButtonElement),
    menu,
    captionRow: find(menu, "[data-open=captions]", HTMLElement),
    narratorRow: find(menu, "[data-open=narrator]", HTMLElement),
    items: new Map(ITEMS.map((item) => [item, find(menu, `[data-item="${item}"]`, HTMLElement)])),
    captionLine: find(player, ".stage .caption", HTMLElement),
    dialog,
    voiceList: find(dialog, ".voices-list", HTMLElement),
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

/** True when the item `item` is checked in `state`. */
const checked = ({ captions }: UiState, item: ItemId): boolean =>
  item === "show:on" ? captions.on : item === "show:off" ? !captions.on : item === `size:${captions.size}`;

/** Shows `value` in the row `row` of the main panel of the menu. The row is one line: a value that
 * is too long ends with "…" (app.css), so the full text is the name of the row and its tooltip:
 * "Narrator: Auto · aula-voice". */
function rowValue(writes: Writes, row: HTMLElement, value: string): void {
  const name = row.querySelector(".name")?.textContent ?? "";
  writes.text(find(row, ".value", HTMLElement), value);
  writes.attribute(row, "aria-label", `${name}: ${value}`);
  writes.attribute(row, "title", `${name}: ${value}`);
}

/** The groups of the voices in the dialog of the voices, in order: a language and its heading. */
const GROUPS = [
  { language: "en-gb", heading: "British English" },
  { language: "en-us", heading: "American English" },
] as const;

/** The rows that the list of the dialog shows: the key of the voices and of the recommended voice
 * that made them. The rows change only when these do. */
const listed = new WeakMap<HTMLElement, string>();

/** The rows of the dialog of the voices: "Use recommended (<name>)", then a section for each group
 * (British English with aula-voice first, then American English), with each voice that the page
 * can run: its name, its gender and its description. */
function voiceRows(list: HTMLElement, runnable: readonly Voice[], recommended: Voice): void {
  const key = `${runnable.join(" ")} ${recommended}`;
  if (listed.get(list) === key) return;
  listed.set(list, key);
  const document = list.ownerDocument;
  const row = (picked: Voice | null, label: string, description: string): HTMLButtonElement => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset["voice"] = picked ?? "";
    const name = document.createElement("span");
    name.className = "voice-name";
    name.textContent = label;
    button.append(name);
    // The name of the row is the name of the voice; its description describes it.
    button.setAttribute("aria-label", label);
    if (description !== "") {
      const text = document.createElement("span");
      text.className = "voice-description";
      text.id = `voice-description-${picked ?? ""}`.replace("/", "-");
      text.textContent = description;
      button.setAttribute("aria-describedby", text.id);
      button.append(text);
    }
    return button;
  };
  const sections = GROUPS.flatMap((group, index) => {
    const shown = runnable.filter((voice) => NARRATORS[voice].language === group.language);
    if (shown.length === 0) return [];
    // Female voices first, as the demo of Phonon lists them.
    const sorted = [
      ...shown.filter((v) => NARRATORS[v].gender === "female"),
      ...shown.filter((v) => NARRATORS[v].gender !== "female"),
    ];
    const section = document.createElement("section");
    const heading = document.createElement("h3");
    heading.id = `voices-group-${String(index)}`;
    heading.textContent = group.heading;
    section.setAttribute("aria-labelledby", heading.id);
    section.append(
      heading,
      ...sorted.map((voice) => {
        const { name, gender, description } = NARRATORS[voice];
        return row(voice, `${name} (${gender})`, description);
      }),
    );
    return [section];
  });
  list.replaceChildren(row(null, `Use recommended (${NARRATORS[recommended].name})`, ""), ...sections);
}

/** The banner that shows, as "<recommended> <picked>": the text changes only when the banner does,
 * so that a screen reader reads it one time. */
const bannered = new WeakMap<HTMLElement, string>();

/** The banner with the names of both voices; null hides it. */
function paintBanner(writes: Writes, dom: UiDom["banner"], shown: ReturnType<typeof banner>): void {
  writes.hidden(dom.box, shown === null);
  if (shown === null) return;
  const key = `${shown.recommended} ${shown.picked}`;
  if (bannered.get(dom.box) === key) return;
  bannered.set(dom.box, key);
  const recommended = NARRATORS[shown.recommended].name;
  const picked = NARRATORS[shown.picked].name;
  const name = (text: string): HTMLElement => {
    const strong = dom.box.ownerDocument.createElement("strong");
    strong.textContent = text;
    return strong;
  };
  dom.text.replaceChildren("This video recommends ", name(recommended), ". You hear ", name(picked), ".");
  writes.text(dom.use, `Use ${recommended}`);
  writes.text(dom.keep, `Keep ${picked}`);
}

/** Writes the DOM of `dom` from `state`: the captions button, the checked items of the Captions
 * submenu, the value of the Captions row ("On · Medium" or "Off") and the size of the caption
 * line; the Narrator row, the dialog of the voices and the voice of the setting in it; the banner
 * and the toast. */
export function render(dom: UiDom, state: UiState, writes: Writes): void {
  const { on, size } = state.captions;
  writes.attribute(dom.captions, "aria-pressed", String(on));
  for (const [item, element] of dom.items) writes.attribute(element, "aria-checked", String(checked(state, item)));
  rowValue(writes, dom.captionRow, on ? `On · ${size.charAt(0).toUpperCase()}${size.slice(1)}` : "Off");
  writes.attribute(dom.captionLine, "data-size", size);
  // A page that runs one voice has no setting to show: the menu has no Narrator row.
  const { picked, runnable } = state.voices;
  writes.hidden(dom.narratorRow, runnable.length < 2);
  // A short value, as the Captions row has: "Auto · <name>" for "Use recommended", else the name of
  // the voice. The word "recommended" is in the dialog, where there is room for it.
  rowValue(
    writes,
    dom.narratorRow,
    picked === null ? `Auto · ${NARRATORS[state.recommended].name}` : NARRATORS[picked].name,
  );
  voiceRows(dom.voiceList, runnable, state.recommended);
  for (const row of dom.voiceList.querySelectorAll<HTMLElement>("[data-voice]"))
    writes.attribute(row, "aria-current", row.dataset["voice"] === (picked ?? "") ? "true" : null);
  // The dialog is modal: the rest of the page is inert while it shows.
  if (state.dialog && !dom.dialog.open) dom.dialog.showModal();
  if (!state.dialog && dom.dialog.open) dom.dialog.close();
  paintBanner(writes, dom.banner, banner(state));
  writes.text(dom.toast, state.toast?.text ?? "");
}

/** The voice of the row `id` of the dialog: "" is "Use recommended". */
const voiceOf = (id: string): Voice | null => {
  if (id === "") return null;
  const found = voices.find((voice) => voice === id);
  if (found === undefined) throw new Error(`the dialog has a voice that the UI does not know: ${id}`);
  return found;
};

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
  // A click on a voice picks it; "Close" or a click on the backdrop (a click on the dialog itself)
  // closes the dialog.
  dom.dialog.addEventListener("click", (event) => {
    if (event.target === dom.dialog) {
      send({ type: "dialog closed" });
      return;
    }
    const button = event.target instanceof Element ? event.target.closest("button") : null;
    if (button === null) return;
    if (button.classList.contains("voices-close")) {
      send({ type: "dialog closed" });
      return;
    }
    const id = button.getAttribute("data-voice");
    if (id !== null) send({ type: "voice click", picked: voiceOf(id) });
  });
  // Escape: the browser closes the dialog.
  dom.dialog.addEventListener("close", () => {
    send({ type: "dialog closed" });
  });
  dom.banner.use.addEventListener("click", () => {
    send({ type: "use recommended click" });
  });
  dom.banner.keep.addEventListener("click", () => {
    send({ type: "keep click" });
  });
  dom.cancel.addEventListener("click", () => {
    send({ type: "cancel click" });
  });
}
