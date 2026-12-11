// The render of the UI state (#1049): `render` writes the DOM from the whole state, and `listen`
// turns the DOM events into `UiEvent`s. It writes each attribute and text through `Writes`, so a
// write that changes nothing costs nothing. It writes ARIA with `setAttribute`.

import { NARRATORS, type Voice, voices } from "@beff/aula-core";
import type { MusicMix } from "@beff/aula-narration";
import type { Pauses } from "@beff/aula-video";

import type { KeptCaptions } from "../parsers.ts";
import { MENU_OPTIONS, MENU_ROWS, type MenuOption, type SettingName, type SettingValues } from "../settings.ts";
import type { Writes } from "../writes.ts";
import {
  banner,
  controlsShown,
  fieldValue,
  type Input,
  isShortcut,
  type ItemId,
  isField,
  isItem,
  ITEMS,
  JUMP,
  type ListPanel,
  pageColors,
  pageMode,
  MENU_KEYS,
  type MenuKey,
  type Panel,
  PANEL_IDS,
  type ResetId,
  rowShown,
  setting,
  TAB_KEYS,
  type TabKey,
  TABS,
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
  /** The tab list, and the tab and the panel of each tab. */
  tabList: HTMLElement;
  tabs: ReadonlyMap<ListPanel, { tab: HTMLButtonElement; panel: HTMLElement }>;
  /** The playlist box (#1260): its header button and its list of videos. */
  playlist: { box: HTMLElement; button: HTMLButtonElement; list: HTMLElement };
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
  /** The dialog of the voices, and its list of voices. */
  dialog: HTMLDialogElement;
  voiceList: HTMLElement;
  /** The Info dialog (#1203). */
  info: HTMLDialogElement;
  /** The player's own context menu, and its one item: "Info". */
  context: HTMLElement;
  contextInfo: HTMLButtonElement;
  /** The banner of a picked voice that is not the voice that the video recommends (#1038). */
  banner: { box: HTMLElement; text: HTMLElement; use: HTMLButtonElement; keep: HTMLButtonElement };
  /** The toast of a voice that did not load, and the "Cancel" of the load of a voice. */
  toast: HTMLElement;
  cancel: HTMLButtonElement;
}

/** The name of the menu with each panel: the label of its row, or "Settings" for the main panel. */
const panelName = (panel: Panel): string => (panel === "main" ? "Settings" : MENU_ROWS[panel].label);

/** True when `id` is a row of the menu. */
const isRow = (id: string): id is keyof typeof MENU_ROWS => id in MENU_ROWS;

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
  const menu = find(player, ".settings-menu", HTMLElement);
  const center = find(player, ".center", HTMLElement);
  const tabList = find(root, "[role=tablist]", HTMLElement);
  const list = (id: ListPanel) => {
    const tab = find(tabList, `[role=tab][data-tab=${id}]`, HTMLButtonElement);
    const panel = find(root, `#${tab.getAttribute("aria-controls") ?? ""}`, HTMLElement);
    return [id, { tab, panel }] as const;
  };
  const box = find(player, ".recommend", HTMLElement);
  const dialog = find(player, "dialog.voices", HTMLDialogElement);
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
    tabList,
    tabs: new Map(TABS.map(list)),
    playlist: {
      box: find(root, ".playlist", HTMLElement),
      button: find(root, ".playlist .series", HTMLButtonElement),
      list: find(root, "#panel-videos", HTMLElement),
    },
    captions: find(player, ".controls .captions", HTMLButtonElement),
    mute: find(player, ".controls .mute", HTMLButtonElement),
    volume: find(player, ".controls .volume", HTMLInputElement),
    fullscreen: find(player, ".controls .fullscreen", HTMLButtonElement),
    settings: find(player, ".controls .settings-button", HTMLButtonElement),
    menu,
    panels: new Map(PANEL_IDS.map((panel) => [panel, find(menu, `[data-panel=${panel}]`, HTMLElement)])),
    items: new Map(ITEMS.map((item) => [item, find(menu, `[data-item="${item}"]`, HTMLElement)])),
    captionLine: find(player, ".stage .caption", HTMLElement),
    dialog,
    voiceList: find(dialog, ".voices-list", HTMLElement),
    info: find(player, "dialog.info", HTMLDialogElement),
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

/** True or false when the item `item` is a radio item of a submenu (the Captions, the Caption
 * position, the Caption colours, the Highlight spoken word, the Speed, the Appearance) and is
 * checked in `state`; null for the other items. */
const checked = (state: UiState, item: ItemId): boolean | null => {
  const captions = setting(state, "captions");
  const speed = setting(state, "speed");
  if (item === "show:on") return captions.on;
  if (item === "show:off") return !captions.on;
  if (item.startsWith("size:")) return item === `size:${captions.size}`;
  if (item.startsWith("speed:")) return item === `speed:${speed}`;
  if (item.startsWith("position:")) return item === `position:${setting(state, "captionPosition")}`;
  if (item.startsWith("colors:")) return item === `colors:${setting(state, "captionColors")}`;
  if (item === "words:on") return setting(state, "captionWords");
  if (item === "words:off") return !setting(state, "captionWords");
  if (item.startsWith("mode:")) return item === `mode:${setting(state, "mode")}`;
  return null;
};

/** The label of the option of `options` whose value is `value`. */
const labelOf = <T>(options: readonly MenuOption<T>[], value: T): string =>
  options.find((option) => option.value === value)?.label ?? String(value);

/** The text of the captions: "On · Medium" or "Off". */
const captionsText = ({ on, size }: KeptCaptions): string =>
  on
    ? `${labelOf(MENU_OPTIONS.captions[0].options, on)} · ${labelOf(MENU_OPTIONS.captions[1].options, size)}`
    : labelOf(MENU_OPTIONS.captions[0].options, on);

/** The text of the pauses: "2 s · 1 s" (between paragraphs, then between sentences). */
const pausesText = ({ paragraphPauseSeconds, sentencePauseSeconds }: Pauses): string =>
  `${String(paragraphPauseSeconds)} s · ${String(sentencePauseSeconds)} s`;

/** The text of the mix: its level, "Level -12.6 dB". */
const mixText = ({ levelDb }: MusicMix): string => `Level ${String(levelDb)} dB`;

/** The text of the value of each setting in the menu: the label of its option in the table of the
 * settings, or its own text (the captions, the pauses, the mix and the narrator). */
const TEXTS: { [K in SettingName]: (value: SettingValues[K]) => string } = {
  narrator: (voice) => NARRATORS[voice].name,
  captions: captionsText,
  captionPosition: (position) => labelOf(MENU_OPTIONS.position[0].options, position),
  captionColors: (colors) => labelOf(MENU_OPTIONS.colors[0].options, colors),
  captionWords: (on) => labelOf(MENU_OPTIONS.words[0].options, on),
  speed: (speed) => labelOf(MENU_OPTIONS.speed[0].options, speed),
  pauses: pausesText,
  mix: mixText,
  mode: (mode) => labelOf(MENU_OPTIONS.mode[0].options, mode),
};

/** The text of the value `value` of the setting `name`. */
const valueText = <K extends SettingName>(name: K, value: SettingValues[K]): string => TEXTS[name](value);

/** The text of the video's value of the setting `name`. */
const videoText = (state: UiState, name: SettingName): string => valueText(name, state.videoValues[name]);

/** True when the row `id` has a submenu with a reset: every row but Advanced (its submenu has no
 * setting) and the narrator (its dialog has "Use recommended"). */
const isResetRow = (id: string): id is Exclude<keyof typeof MENU_ROWS, "advanced" | "narrator"> =>
  id in MENU_ROWS && id !== "advanced" && id !== "narrator";

/** The reset item of the submenu of each row that has one, and the words of its value: the mode's
 * Auto is the browser's mode (#1214); each other setting's Auto is the video's value. */
const RESETS: readonly (readonly [ResetId, Exclude<SettingName, "narrator">, string])[] = Object.keys(MENU_ROWS)
  .filter(isResetRow)
  .map(
    (row) =>
      [`reset:${row}`, MENU_ROWS[row].setting, row === "mode" ? "the browser's mode" : "the video's value"] as const,
  );

/** Shows the setting `name` in its row of the main panel of the menu (#1158): "Auto · <value>" for
 * the video's value, else the viewer's value alone, with a mark (`data-choice="viewer"`,
 * app.css). The row is one line: a value that is too long ends with "…" (app.css), so the full
 * text is the name of the row and its tooltip: "Narrator: Auto · aula-voice". */
function rowValue(writes: Writes, row: HTMLElement, state: UiState, name: SettingName): void {
  const shown = valueText(name, setting(state, name));
  const choice = state.settings[name]._tag;
  const value = choice === "video" ? `Auto · ${shown}` : shown;
  const label = row.querySelector(".name")?.textContent ?? "";
  writes.text(find(row, ".value", HTMLElement), value);
  writes.attribute(row, "data-choice", choice);
  writes.attribute(row, "aria-label", `${label}: ${value}`);
  writes.attribute(row, "title", `${label}: ${value}`);
}

/** The item of `dom`. */
const item = (dom: UiDom, id: ItemId): HTMLElement => {
  const found = dom.items.get(id);
  if (!found) throw new Error(`the page has no [data-item="${id}"]`);
  return found;
};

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

/** Writes the DOM of `dom` from `state`: the dialog of the voices, the voice of the setting in it,
 * the banner and the toast; the settings button and the panel of the menu that shows
 * (the main panel while the menu is closed, so that the next open shows it), the value of each row
 * (the Narrator row, the Captions row "On · Medium" or "Off", the Speed row "1.5×"; "Auto · " first
 * for the video's value), the "Auto: …" items, the captions button, the checked items
 * of the submenus, the size, the place and the colours of the caption line, the mute button and the volume
 * slider. The menu
 * is always laid out: it opens and closes with its visibility (app.css), so the stage needs no
 * layout. */
export function render(dom: UiDom, state: UiState, writes: Writes): void {
  const { menu } = state;
  const panel = menu.open ? menu.panel : "main";
  writes.attribute(dom.settings, "aria-expanded", String(menu.open));
  writes.attribute(dom.menu, "aria-label", panelName(panel));
  // The note of the panel that shows is the description of the menu (#1266); the main panel has none.
  writes.attribute(dom.menu, "aria-describedby", panel === "main" ? null : `settings-note-${panel}`);
  for (const [id, element] of dom.panels) writes.hidden(element, id !== panel);
  // A page that runs one voice has no setting to show: the menu has no Narrator row. Its reset is
  // "Use recommended" in the dialog of the voices, where there is room for the word.
  const { runnable } = state;
  writes.hidden(item(dom, "narrator"), !rowShown(state, "narrator"));
  // A video that forces a mode has no Appearance row (#1214).
  writes.hidden(item(dom, "mode"), !rowShown(state, "mode"));
  const root = dom.player.ownerDocument.documentElement;
  writes.attribute(root, "data-mode", pageMode(state));
  // The colours of the theme of the video (#1157): the accent of the page in its mode, and the
  // player box in the background of the picture, which does not change with the mode. Before the
  // build loads a video, `PAGE_TOKENS` (@beff/aula-core/page-tokens) has them; a write of "" restores it.
  const colors = pageColors(state);
  writes.style(root, "--aula-accent", colors?.accent ?? "");
  writes.style(dom.player, "--aula-stage", colors?.stage ?? "");
  for (const row of Object.keys(MENU_ROWS).filter(isRow)) {
    const entry = MENU_ROWS[row];
    if ("setting" in entry) rowValue(writes, item(dom, row), state, entry.setting);
  }
  // The number of each field of the Pauses and the Music submenus. A field with the focus is the
  // viewer's while they type: its change sets it (`field change`).
  for (const id of ITEMS) {
    if (!isField(id)) continue;
    const field = item(dom, id);
    if (field instanceof HTMLInputElement && field !== field.ownerDocument.activeElement)
      writes.value(field, String(fieldValue(state, id)));
  }
  // "Auto: the video's value (<value>)" of the submenus ("Auto: the browser's mode (<value>)" for the mode).
  for (const [id, name, words] of RESETS) writes.text(item(dom, id), `Auto: ${words} (${videoText(state, name)})`);
  const { on, size } = setting(state, "captions");
  writes.attribute(dom.captions, "aria-pressed", String(on));
  for (const [id, element] of dom.items) {
    const value = checked(state, id);
    if (value !== null) writes.attribute(element, "aria-checked", String(value));
  }
  writes.attribute(dom.captionLine, "data-size", size);
  writes.attribute(dom.captionLine, "data-position", setting(state, "captionPosition"));
  writes.attribute(dom.captionLine, "data-colors", setting(state, "captionColors"));
  writes.attribute(dom.mute, "aria-pressed", String(state.muted));
  writes.value(dom.volume, String(state.volume));
  voiceRows(dom.voiceList, runnable, state.videoValues.narrator);
  const { narrator } = state.settings;
  const current = narrator._tag === "video" ? "" : narrator.value;
  for (const row of dom.voiceList.querySelectorAll<HTMLElement>("[data-voice]"))
    writes.attribute(row, "aria-current", row.dataset["voice"] === current ? "true" : null);
  // The dialog is modal: the rest of the page is inert while it shows.
  if (state.dialog && !dom.dialog.open) dom.dialog.showModal();
  if (!state.dialog && dom.dialog.open) dom.dialog.close();
  if (state.info && !dom.info.open) dom.info.showModal();
  if (!state.info && dom.info.open) dom.info.close();
  // The context menu at the point of the click; app.css keeps it in the player.
  writes.hidden(dom.context, state.context === null);
  if (state.context !== null) {
    writes.style(dom.context, "--aula-context-x", `${String(state.context.x)}px`);
    writes.style(dom.context, "--aula-context-y", `${String(state.context.y)}px`);
  }
  paintBanner(writes, dom.banner, banner(state));
  writes.text(dom.toast, state.toast?.text ?? "");
  paintControls(dom, state, writes);
}

/** The controls over the picture: shown or hidden (one attribute, written only when it changes, so
 * a move of the mouse writes nothing), the kind of the input, the center buttons, the full screen
 * button, the tabs (the selected tab, the only one in the order of Tab, and its panel show), and
 * the playlist box: open or closed, and none for a list of one video. */
function paintControls(dom: UiDom, state: UiState, writes: Writes): void {
  writes.attribute(dom.player, "data-controls", controlsShown(state) ? "shown" : "hidden");
  writes.attribute(dom.player, "data-input", state.controls.input);
  for (const button of [dom.centerPlay, dom.back, dom.forward])
    writes.attribute(button, "disabled", state.chosen ? null : "");
  // A browser that does not allow full screen (an iPhone) has no button.
  writes.hidden(dom.fullscreen, !state.canFullscreen);
  for (const [id, { tab, panel }] of dom.tabs) {
    const selected = id === state.tab;
    writes.attribute(tab, "aria-selected", String(selected));
    writes.attribute(tab, "tabindex", selected ? "0" : "-1");
    writes.hidden(panel, !selected);
  }
  writes.hidden(dom.playlist.box, !state.manyVideos);
  writes.attribute(dom.playlist.button, "aria-expanded", String(state.playlist));
  writes.hidden(dom.playlist.list, !state.playlist);
}

/** The voice of the row `id` of the dialog: "" is "Use recommended". */
const voiceOf = (id: string): Voice | null => {
  if (id === "") return null;
  const found = voices.find((voice) => voice === id);
  if (found === undefined) throw new Error(`the dialog has a voice that the UI does not know: ${id}`);
  return found;
};

/** True when `key` is a key of the tab list that the state handles. */
const isTabKey = (key: string): key is TabKey => TAB_KEYS.some((known) => known === key);

/** True when `key` is a key of the open menu that the state handles. */
const isMenuKey = (key: string): key is MenuKey => MENU_KEYS.some((known) => known === key);

/** The id of the item `element` is in, or null. */
const itemOf = (element: Element | null): ItemId | null => {
  const id = element?.closest("[data-item]")?.getAttribute("data-item") ?? null;
  if (id === null) return null;
  if (!isItem(id)) throw new Error(`the menu has an item that the UI does not know: ${id}`);
  return id;
};

/** The kind of the input of `event`: a pen is a mouse. */
const inputOf = (event: PointerEvent): Input => (event.pointerType === "touch" ? "touch" : "mouse");

/** True when `target` is in a control, a field, the menu or a dialog: there a key is its own, not
 * a shortcut. */
const ownsKeys = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest("button, input, select, textarea, a, [role=menu], dialog") !== null;

/** Sends a `UiEvent` for each event of the viewer on `dom`; `now` is the time of the page's clock,
 * in milliseconds. A key of the menu that the state handles does not do its default action (a
 * scroll of the page), apart from Tab, which moves the focus out of the menu. A shortcut key does
 * not do its default action either. */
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
  dom.menu.addEventListener("click", (event) => {
    const id = itemOf(event.target instanceof Element ? event.target : null);
    if (id !== null) send({ type: "menu click", item: id });
  });
  dom.menu.addEventListener("keydown", (event) => {
    const { key } = event;
    if (!isMenuKey(key)) return;
    // In a number field, Left, Right, Home and End move in its text.
    if (
      event.target instanceof HTMLInputElement &&
      key !== "ArrowUp" &&
      key !== "ArrowDown" &&
      key !== "Escape" &&
      key !== "Tab"
    )
      return;
    if (key !== "Tab") event.preventDefault();
    const focused = document.activeElement;
    send({ type: "menu key", key, at: focused && dom.menu.contains(focused) ? itemOf(focused) : null });
  });
  // A number field: its number when the viewer leaves it or presses Enter.
  dom.menu.addEventListener("change", (event) => {
    const id = itemOf(event.target instanceof HTMLInputElement ? event.target : null);
    if (id === null || !isField(id) || !(event.target instanceof HTMLInputElement)) return;
    send({ type: "field change", field: id, value: event.target.valueAsNumber });
  });
  document.addEventListener("click", (event) => {
    if (event.target instanceof Node && !dom.menu.contains(event.target) && !dom.settings.contains(event.target))
      send({ type: "outside click" });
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
  // A right-click or a long press on the player opens its own context menu in place of the
  // browser's; in a dialog and on a link it is the browser's (to copy a text or a link, or to open
  // the link in a new window).
  dom.player.addEventListener("contextmenu", (event) => {
    if (event.target instanceof Element && event.target.closest("dialog, a") !== null) return;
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
  // "Close" or a click on the backdrop closes the Info dialog; Escape: the browser closes it.
  dom.info.addEventListener("click", (event) => {
    const button = event.target instanceof Element ? event.target.closest("button") : null;
    if (event.target === dom.info || button?.classList.contains("info-close") === true) send({ type: "info closed" });
  });
  dom.info.addEventListener("close", () => {
    send({ type: "info closed" });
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

/** The events of the controls over the picture (#1039): the pointers, the clicks and the taps, the
 * center buttons, the drag of the seek bar, the keyboard focus, the shortcut keys and the heads of
 * the panels. */
function listenControls(dom: UiDom, send: (event: UiEvent) => void, now: () => number): void {
  const document = dom.player.ownerDocument;
  const controls = (target: EventTarget | null): boolean =>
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
    if (event.target instanceof Element && event.target.closest("button") !== null) return;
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
  document.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || ownsKeys(event.target)) return;
    const key = event.key.toLowerCase();
    if (!isShortcut(key)) return;
    event.preventDefault();
    send({ type: "shortcut", key, at: now() });
  });
  dom.playlist.button.addEventListener("click", () => {
    send({ type: "playlist click" });
  });
  for (const [id, { tab }] of dom.tabs) {
    tab.addEventListener("click", () => {
      send({ type: "tab click", tab: id });
    });
    tab.addEventListener("keydown", (event) => {
      const { key } = event;
      if (!isTabKey(key)) return;
      // A tab is a button: the shortcut keys of the player (`ownsKeys`) do not see the key.
      event.preventDefault();
      send({ type: "tab key", key, at: id });
    });
  }
}
