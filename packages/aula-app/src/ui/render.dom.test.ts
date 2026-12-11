import { type Voice, voices as allVoices } from "@beff/aula-core";
import { beforeEach, expect, test } from "vitest";

import { AULA_LINK_NAME, AULA_URL, MARKUP } from "../markup.ts";
import type { KeptCaptions } from "../parsers.ts";
import { type Choices, MENU_ROWS, type Speed, VIDEO, viewer } from "../settings.ts";
import { Writes } from "../writes.ts";
import { listen, render, type UiDom, uiDom } from "./render.ts";
import { isItem, type ItemId, ITEMS, type Panel, start, type UiEvent, type UiState } from "./state.ts";

let dom: UiDom;
beforeEach(() => {
  document.body.innerHTML = MARKUP;
  dom = uiDom(document.body);
});

/** The item `item` of the menu. */
const item = (id: ItemId): HTMLElement => dom.items.get(id) ?? document.body;

/** The panel `panel` of the menu. */
const panel = (id: Panel): HTMLElement => dom.panels.get(id) ?? document.body;

/** The ids of the checked items of the menu. */
const checked = (): ItemId[] => ITEMS.filter((id) => item(id).getAttribute("aria-checked") === "true");

/** The start state with `change`. */
const state = (change: Partial<UiState>): UiState => ({ ...start(), ...change });

/** The start state with the choices `choices`. */
const choosing = (choices: Partial<Choices>, change: Partial<UiState> = {}): UiState =>
  state({ settings: { ...start().settings, ...choices }, ...change });

/** The start state with the viewer's captions `captions`. */
const captioned = (captions: KeptCaptions): UiState => choosing({ captions: viewer(captions) });

/** The start state with the viewer's speed `speed`. */
const sped = (speed: Speed): UiState => choosing({ speed: viewer(speed) });

/** An isolated page on a video that recommends Maeve, with the voice `picked` (null: "Use
 * recommended"). */
const onMaeve = (picked: Voice | null, change: Partial<UiState> = {}): UiState => {
  const theme = {
    narrator: "phonon/maeve",
    captions: { on: true, size: "medium", position: "bottom", colors: "white-on-dark" },
    pauses: { paragraphPauseSeconds: 2, sentencePauseSeconds: 1 },
    mode: "viewer",
    page: { accent: { light: "#0B57D0", dark: "#8AB4F8" }, article: true, slides: true },
    background: "#0F1318",
  } as const;
  return choosing(
    { narrator: picked === null ? VIDEO : viewer(picked) },
    {
      runnable: allVoices,
      videoValues: { ...start().videoValues, narrator: "phonon/maeve" },
      video: { name: "voice-phonon", theme },
      ...change,
    },
  );
};

/** The rows of the dialog of the voices. */
const rows = (): HTMLElement[] => [...dom.voiceList.querySelectorAll<HTMLElement>("button")];
/** The row of the dialog whose name is `name`. */
const row = (name: string): HTMLElement => {
  const found = rows().find((button) => button.getAttribute("aria-label") === name);
  if (!found) throw new Error(`the dialog has no row ${name}`);
  return found;
};
/** The heading of the section `section` of the dialog. */
const heading = (section: Element | undefined): string | null | undefined =>
  section && document.getElementById(section.getAttribute("aria-labelledby") ?? "")?.textContent;
/** The names of the rows with `aria-current`. */
const current = (): (string | null)[] =>
  rows()
    .filter((button) => button.getAttribute("aria-current") === "true")
    .map((button) => button.getAttribute("aria-label"));

test("the captions off, small: the button is not pressed, 'Off' and 'Small' are checked, and the row says 'Off'", () => {
  render(dom, captioned({ on: false, size: "small" }), new Writes());
  expect(dom.captions.getAttribute("aria-pressed")).toBe("false");
  expect(checked()).toEqual([
    "show:off",
    "size:small",
    "position:bottom",
    "colors:white-on-dark",
    "words:off",
    "speed:1",
    "mode:light",
  ]);
  expect(item("captions").querySelector(".value")?.textContent).toBe("Off");
  expect(item("captions").getAttribute("aria-label")).toBe("Captions: Off");
  expect(item("captions").getAttribute("title")).toBe("Captions: Off");
  expect(dom.captionLine.getAttribute("data-size")).toBe("small");
});

test("the captions on, large: the button is pressed, 'On' and 'Large' are checked, and the row says 'On · Large'", () => {
  const writes = new Writes();
  render(dom, captioned({ on: false, size: "small" }), writes);
  render(dom, captioned({ on: true, size: "large" }), writes);
  expect(dom.captions.getAttribute("aria-pressed")).toBe("true");
  expect(checked()).toEqual([
    "show:on",
    "size:large",
    "position:bottom",
    "colors:white-on-dark",
    "words:off",
    "speed:1",
    "mode:light",
  ]);
  expect(item("captions").querySelector(".value")?.textContent).toBe("On · Large");
  expect(item("captions").getAttribute("aria-label")).toBe("Captions: On · Large");
  expect(dom.captionLine.getAttribute("data-size")).toBe("large");
});

test("the speed 1.5: its item is checked, and the Speed row says '1.5×'", () => {
  render(dom, sped(1.5), new Writes());
  expect(checked()).toEqual([
    "show:on",
    "size:medium",
    "position:bottom",
    "colors:white-on-dark",
    "words:off",
    "speed:1.5",
    "mode:light",
  ]);
  expect(item("speed").querySelector(".value")?.textContent).toBe("1.5×");
  expect(item("speed").getAttribute("aria-label")).toBe("Speed: 1.5×");
});

test("each row shows 'Auto · <value>' for the video's value, and the viewer's value alone with a mark; each submenu has 'Auto: the video's value'", () => {
  const writes = new Writes();
  const theme = {
    narrator: "phonon/maeve",
    captions: { on: false, size: "large", position: "bottom", colors: "white-on-dark" },
    pauses: { paragraphPauseSeconds: 2, sentencePauseSeconds: 1 },
    mode: "viewer",
    page: { accent: { light: "#0B57D0", dark: "#8AB4F8" }, article: true, slides: true },
    background: "#0F1318",
  } as const;
  const video = {
    runnable: allVoices,
    videoValues: { ...start().videoValues, narrator: theme.narrator, captions: theme.captions },
  };
  render(dom, choosing({}, video), writes);
  const shown = (id: "narrator" | "captions" | "speed") => ({
    value: item(id).querySelector(".value")?.textContent,
    label: item(id).getAttribute("aria-label"),
    choice: item(id).getAttribute("data-choice"),
  });
  expect(shown("narrator")).toEqual({ value: "Auto · Maeve", label: "Narrator: Auto · Maeve", choice: "video" });
  expect(shown("captions")).toEqual({ value: "Auto · Off", label: "Captions: Auto · Off", choice: "video" });
  expect(shown("speed")).toEqual({ value: "Auto · 1×", label: "Speed: Auto · 1×", choice: "video" });
  // The video's value of the captions shows in their submenu, and on the caption line.
  expect(checked()).toEqual([
    "show:off",
    "size:large",
    "position:bottom",
    "colors:white-on-dark",
    "words:off",
    "speed:1",
    "mode:light",
  ]);
  expect(dom.captionLine.getAttribute("data-size")).toBe("large");
  expect(item("reset:captions").textContent).toBe("Auto: the video's value (Off)");
  expect(item("reset:speed").textContent).toBe("Auto: the video's value (1×)");
  // The viewer's values: the value alone, with the mark.
  render(
    dom,
    choosing(
      { narrator: viewer("phonon/hugh"), captions: viewer({ on: true, size: "small" }), speed: viewer(1) },
      video,
    ),
    writes,
  );
  expect(shown("narrator")).toEqual({ value: "Hugh", label: "Narrator: Hugh", choice: "viewer" });
  expect(shown("captions")).toEqual({ value: "On · Small", label: "Captions: On · Small", choice: "viewer" });
  expect(shown("speed")).toEqual({ value: "1×", label: "Speed: 1×", choice: "viewer" });
  // The reset still names the video's value.
  expect(item("reset:captions").textContent).toBe("Auto: the video's value (Off)");
});

test("a click on 'Auto: the video's value' of a submenu is an event", () => {
  const events: UiEvent[] = [];
  listen(
    dom,
    (event) => events.push(event),
    () => 0,
  );
  item("reset:captions").click();
  item("reset:speed").click();
  expect(events.filter((event) => event.type === "menu click")).toEqual([
    { type: "menu click", item: "reset:captions" },
    { type: "menu click", item: "reset:speed" },
  ]);
});

test("the menu closed, open on its main panel, open on the Captions submenu, closed again", () => {
  const writes = new Writes();
  const shows = (): { expanded: string | null; label: string | null; main: boolean; captions: boolean } => ({
    expanded: dom.settings.getAttribute("aria-expanded"),
    label: dom.menu.getAttribute("aria-label"),
    main: !panel("main").hidden,
    captions: !panel("captions").hidden,
  });
  render(dom, start(), writes);
  expect(shows()).toEqual({ expanded: "false", label: "Settings", main: true, captions: false });
  render(dom, state({ menu: { open: true, panel: "main" } }), writes);
  expect(shows()).toEqual({ expanded: "true", label: "Settings", main: true, captions: false });
  render(dom, state({ menu: { open: true, panel: "captions" } }), writes);
  expect(shows()).toEqual({ expanded: "true", label: "Captions", main: false, captions: true });
  // A closed menu shows its main panel on the next open.
  render(dom, start(), writes);
  expect(shows()).toEqual({ expanded: "false", label: "Settings", main: true, captions: false });
});

test("each row that opens a submenu is described by the note at the top of its submenu (#1266); the Narrator row has none", () => {
  const submenus = ["captions", "speed", "advanced", "words", "position", "colors", "pauses", "mix", "mode"] as const;
  // The list is each row of the table with a note.
  expect(submenus).toHaveLength(Object.values(MENU_ROWS).filter((entry) => "note" in entry).length);
  expect(item("narrator").getAttribute("aria-describedby")).toBeNull();
  for (const id of submenus) {
    const element = item(id);
    expect(element.getAttribute("data-open")).toBe(id);
    expect(element.getAttribute("aria-describedby")).toBe(`settings-note-${id}`);
    const noted = document.getElementById(`settings-note-${id}`);
    if (noted === null) throw new Error(`the page has no #settings-note-${id}`);
    expect(noted.textContent).toBe(MENU_ROWS[id].note);
    expect(noted.textContent?.trim()).not.toBe("");
    expect(noted.getAttribute("aria-hidden")).toBe("true");
    expect(noted.hasAttribute("data-item")).toBe(false);
    expect(noted.closest("[data-panel]")?.getAttribute("data-panel")).toBe(id);
    // The note is under the Back row of its panel.
    expect(item(`back:${id}`).compareDocumentPosition(noted) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  }
});

test("the open menu is described by the note of the panel that shows (#1266); the main panel has none", () => {
  const writes = new Writes();
  const showing = (panelId: Panel): string | null => {
    render(dom, state({ menu: { open: true, panel: panelId } }), writes);
    return dom.menu.getAttribute("aria-describedby");
  };
  expect(showing("main")).toBeNull();
  for (const panelId of [
    "advanced",
    "captions",
    "position",
    "colors",
    "words",
    "speed",
    "pauses",
    "mix",
    "mode",
  ] as const)
    expect(showing(panelId)).toBe(`settings-note-${panelId}`);
  render(dom, start(), writes);
  expect(dom.menu.getAttribute("aria-describedby")).toBeNull();
});

test("the 'Highlight spoken word' row opens the submenu with that name (#1266)", () => {
  render(dom, state({ menu: { open: true, panel: "words" } }), new Writes());
  expect(item("words").querySelector(".name")?.textContent).toBe("Highlight spoken word");
  expect(item("words").getAttribute("aria-label")).toBe("Highlight spoken word: Auto · Off");
  expect(item("words").getAttribute("aria-describedby")).toBe("settings-note-words");
  expect(dom.menu.getAttribute("aria-label")).toBe("Highlight spoken word");
  expect(item("back:words").getAttribute("aria-label")).toBe("Back: Highlight spoken word");
  expect(panel("words").hidden).toBe(false);
  expect(panel("words").querySelector("[role=group]")?.getAttribute("aria-label")).toBe("Highlight spoken word");
});

test("the Narrator row shows only when the page runs 2 voices or more; the radio items only have aria-checked", () => {
  const writes = new Writes();
  render(dom, start(), writes);
  expect(item("narrator").hidden).toBe(true);
  render(dom, state({ runnable: ["aula/aula", "phonon/hugh"] }), writes);
  expect(item("narrator").hidden).toBe(false);
  render(dom, state({ runnable: ["aula/aula"] }), writes);
  expect(item("narrator").hidden).toBe(true);
  for (const id of ["narrator", "captions", "back:captions"] as const)
    expect(item(id).hasAttribute("aria-checked")).toBe(false);
});

test("the mute button is pressed while muted, and the slider shows the volume", () => {
  const writes = new Writes();
  render(dom, start(), writes);
  expect(dom.mute.getAttribute("aria-pressed")).toBe("false");
  expect(dom.volume.value).toBe("1");
  render(dom, state({ muted: true, volume: 0.35 }), writes);
  expect(dom.mute.getAttribute("aria-pressed")).toBe("true");
  expect(dom.volume.value).toBe("0.35");
});

test("a click on a control or an item of the menu is an event; a click out of the menu and its button is an 'outside click'", () => {
  const events: UiEvent[] = [];
  listen(
    dom,
    (event) => events.push(event),
    () => 0,
  );
  dom.settings.click();
  item("captions").click();
  item("size:large").click();
  item("back:captions").click();
  item("narrator").click();
  dom.captions.click();
  dom.mute.click();
  dom.fullscreen.click();
  expect(events).toEqual([
    { type: "settings click" },
    { type: "menu click", item: "captions" },
    { type: "menu click", item: "size:large" },
    { type: "menu click", item: "back:captions" },
    { type: "menu click", item: "narrator" },
    { type: "captions click" },
    { type: "outside click" },
    { type: "mute click" },
    { type: "outside click" },
    { type: "fullscreen click" },
    { type: "outside click" },
  ]);
});

test("a move of the volume slider is an event with its value", () => {
  const events: UiEvent[] = [];
  listen(
    dom,
    (event) => events.push(event),
    () => 0,
  );
  dom.volume.value = "0.25";
  dom.volume.dispatchEvent(new Event("input", { bubbles: true }));
  expect(events).toEqual([{ type: "volume", value: 0.25 }]);
});

/** Sends the key `key` to `target`; true when the default action of the key was stopped. */
const press = (target: HTMLElement, key: string): boolean => {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event.defaultPrevented;
};

test("Down and Up on the settings button are events, with no scroll of the page; other keys are none", () => {
  const events: UiEvent[] = [];
  listen(
    dom,
    (event) => events.push(event),
    () => 0,
  );
  expect(press(dom.settings, "ArrowDown")).toBe(true);
  expect(press(dom.settings, "ArrowUp")).toBe(true);
  expect(press(dom.settings, "ArrowLeft")).toBe(false);
  expect(events).toEqual([
    { type: "settings key", key: "ArrowDown" },
    { type: "settings key", key: "ArrowUp" },
  ]);
});

test("a key in the menu is an event with the item that has the focus; Tab keeps its default action; other keys are none", () => {
  const events: UiEvent[] = [];
  listen(
    dom,
    (event) => events.push(event),
    () => 0,
  );
  panel("captions").hidden = false;
  item("show:on").focus();
  expect(press(item("show:on"), "ArrowUp")).toBe(true);
  expect(press(item("show:on"), "Escape")).toBe(true);
  expect(press(item("show:on"), "Tab")).toBe(false);
  expect(press(item("show:on"), "a")).toBe(false);
  expect(press(item("show:on"), "Enter")).toBe(false);
  // No item has the focus.
  dom.settings.focus();
  press(dom.menu, "End");
  // The focus in the menu is an event too (the keyboard focus in the controls).
  expect(events.filter((event) => event.type !== "focus")).toEqual([
    { type: "menu key", key: "ArrowUp", at: "show:on" },
    { type: "menu key", key: "Escape", at: "show:on" },
    { type: "menu key", key: "Tab", at: "show:on" },
    { type: "menu key", key: "End", at: null },
  ]);
});

test("the Narrator row shows the setting: 'Auto · <recommended>', or the name of the picked voice", () => {
  const writes = new Writes();
  render(dom, onMaeve(null), writes);
  expect(item("narrator").hidden).toBe(false);
  expect(item("narrator").querySelector(".value")?.textContent).toBe("Auto · Maeve");
  expect(item("narrator").getAttribute("aria-label")).toBe("Narrator: Auto · Maeve");
  expect(item("narrator").getAttribute("title")).toBe("Narrator: Auto · Maeve");
  render(dom, onMaeve("phonon/hugh"), writes);
  expect(item("narrator").getAttribute("aria-label")).toBe("Narrator: Hugh");
  // The longest name: the full text is in the name and the tooltip of the row.
  render(dom, onMaeve("phonon/elodie-rose"), writes);
  expect(item("narrator").querySelector(".value")?.textContent).toBe("Elodie-Rose");
  expect(item("narrator").getAttribute("title")).toBe("Narrator: Elodie-Rose");
  render(dom, state({ runnable: allVoices }), writes);
  expect(item("narrator").getAttribute("aria-label")).toBe("Narrator: Auto · aula-voice");
});

test("the dialog lists 'Use recommended', then British English with aula-voice first, then American English", () => {
  render(dom, onMaeve(null), new Writes());
  expect(rows()[0]?.getAttribute("aria-label")).toBe("Use recommended (Maeve)");
  const sections = [...dom.voiceList.querySelectorAll("section")];
  expect(sections.map(heading)).toEqual(["British English", "American English"]);
  const first = sections[0]?.querySelector("button");
  expect(first?.getAttribute("aria-label")).toBe("aula-voice (female)");
  // Each voice has its name, its gender and its description.
  const maeve = row("Maeve (female)");
  const description = document.getElementById(maeve.getAttribute("aria-describedby") ?? "");
  expect(description?.textContent).toMatch(/^A sparky, attentive British English/);
  expect(row("Hugh (male)").dataset["voice"]).toBe("phonon/hugh");
});

test("the row of the setting is the current one", () => {
  const writes = new Writes();
  render(dom, onMaeve(null), writes);
  expect(current()).toEqual(["Use recommended (Maeve)"]);
  render(dom, onMaeve("aula/aula"), writes);
  expect(current()).toEqual(["aula-voice (female)"]);
  render(dom, onMaeve("phonon/hugh"), writes);
  expect(current()).toEqual(["Hugh (male)"]);
});

test("the dialog opens and closes with the state", () => {
  const writes = new Writes();
  render(dom, onMaeve(null, { dialog: true }), writes);
  expect(dom.dialog.open).toBe(true);
  render(dom, onMaeve(null), writes);
  expect(dom.dialog.open).toBe(false);
});

test("the banner names the recommended voice and the picked voice, with its two buttons", () => {
  const writes = new Writes();
  render(dom, onMaeve("aula/aula"), writes);
  expect(dom.banner.box.hidden).toBe(false);
  expect(dom.banner.box.getAttribute("role")).toBe("status");
  expect(dom.banner.text.textContent).toBe("This video recommends Maeve. You hear aula-voice.");
  expect([...dom.banner.text.querySelectorAll("strong")].map((name) => name.textContent)).toEqual([
    "Maeve",
    "aula-voice",
  ]);
  expect(dom.banner.use.textContent).toBe("Use Maeve");
  expect(dom.banner.keep.textContent).toBe("Keep aula-voice");
  // The banner does not take the focus.
  expect(dom.banner.box.contains(document.activeElement)).toBe(false);
  render(dom, onMaeve("aula/aula", { answered: ["voice-phonon"] }), writes);
  expect(dom.banner.box.hidden).toBe(true);
});

test("the toast shows its text, and is empty with none", () => {
  const writes = new Writes();
  render(dom, state({ toast: { id: 1, text: "The voice Hugh did not load: x: HTTP 404" } }), writes);
  expect(dom.toast.textContent).toBe("The voice Hugh did not load: x: HTTP 404");
  expect(dom.toast.getAttribute("role")).toBe("alert");
  render(dom, state({}), writes);
  expect(dom.toast.textContent).toBe("");
});

test("a click on a voice, on 'Close', on the banner or on 'Cancel' is an event", () => {
  render(dom, onMaeve("aula/aula"), new Writes());
  const events: UiEvent[] = [];
  listen(
    dom,
    (event) => events.push(event),
    () => 0,
  );
  row("Hugh (male)").click();
  row("Use recommended (Maeve)").click();
  dom.dialog.querySelector<HTMLElement>(".voices-close")?.click();
  dom.banner.use.click();
  dom.banner.keep.click();
  dom.cancel.click();
  // A click in the dialog or on the stage is out of the menu too.
  expect(events.filter((event) => event.type !== "outside click")).toEqual([
    { type: "voice click", picked: "phonon/hugh" },
    { type: "voice click", picked: null },
    { type: "dialog closed" },
    { type: "use recommended click" },
    { type: "keep click" },
    { type: "cancel click" },
  ]);
});

/** The state of a video that plays, with `changes` to its controls. */
const playingWith = (changes: Partial<UiState["controls"]> = {}): UiState => {
  const base = start();
  return { ...base, chosen: true, controls: { ...base.controls, playing: true, ...changes } };
};

test("the player shows or hides its controls from the state, and names the kind of its input", () => {
  const writes = new Writes();
  render(dom, start(), writes);
  expect(dom.player.getAttribute("data-controls")).toBe("shown");
  expect(dom.player.getAttribute("data-input")).toBe("mouse");
  render(dom, playingWith({ input: "touch" }), writes);
  expect(dom.player.getAttribute("data-controls")).toBe("hidden");
  expect(dom.player.getAttribute("data-input")).toBe("touch");
  render(dom, playingWith({ input: "touch", awake: true, until: 3000, timer: true }), writes);
  expect(dom.player.getAttribute("data-controls")).toBe("shown");
});

test("a move of the mouse while the controls show writes nothing to the DOM", () => {
  const writes = new Writes();
  render(dom, playingWith({ awake: true, until: 3000, timer: true }), writes);
  const observer = new MutationObserver(() => undefined);
  observer.observe(document.body, { subtree: true, attributes: true, childList: true, characterData: true });
  for (let at = 100; at < 2000; at += 100)
    render(dom, playingWith({ awake: true, until: at + 3000, timer: true }), writes);
  expect(observer.takeRecords()).toEqual([]);
  observer.disconnect();
});

test("the center buttons work once a video is chosen; the full screen button shows only where the browser has the API", () => {
  const writes = new Writes();
  render(dom, start(), writes);
  expect([dom.centerPlay.disabled, dom.back.disabled, dom.forward.disabled]).toEqual([true, true, true]);
  expect(dom.fullscreen.hidden).toBe(true);
  render(dom, state({ chosen: true, canFullscreen: true }), writes);
  expect([dom.centerPlay.disabled, dom.back.disabled, dom.forward.disabled]).toEqual([false, false, false]);
  expect(dom.fullscreen.hidden).toBe(false);
});

test("the tabs of the video: Chapters and Transcript, with the ARIA of the tabs pattern; only the panel of the selected tab shows, and only the selected tab is in the order of Tab", () => {
  const tabs = [...dom.tabList.querySelectorAll<HTMLElement>("[role=tab]")];
  expect(dom.tabList.getAttribute("role")).toBe("tablist");
  expect(tabs.map((tab) => tab.textContent)).toEqual(["Chapters", "Transcript"]);
  for (const tab of tabs) {
    const controlled = document.getElementById(tab.getAttribute("aria-controls") ?? "");
    expect(controlled?.getAttribute("role")).toBe("tabpanel");
    expect(controlled?.getAttribute("aria-labelledby")).toBe(tab.id);
    expect(controlled?.getAttribute("tabindex")).toBe("0");
  }
  // The panels follow the tab list, in the order of the tabs.
  const order = [...document.querySelectorAll(".side > [role=tablist], .side > .panel")].map((one) => one.id);
  expect(order).toEqual(["", "panel-chapters", "panel-transcript"]);
  const writes = new Writes();
  const shown = () => ({
    selected: tabs.map((tab) => tab.getAttribute("aria-selected")),
    tabindex: tabs.map((tab) => tab.getAttribute("tabindex")),
    panels: [...dom.tabs.values()].map((one) => one.panel.hidden),
  });
  render(dom, start(), writes);
  expect(shown()).toEqual({ selected: ["true", "false"], tabindex: ["0", "-1"], panels: [false, true] });
  render(dom, state({ tab: "transcript" }), writes);
  expect(shown()).toEqual({ selected: ["false", "true"], tabindex: ["-1", "0"], panels: [true, false] });
});

test("the playlist box (#1260): under the title block and above the tabs; its header opens and closes its list; none for a list of one video", () => {
  const side = [...document.querySelectorAll(".side > *")].map((one) => one.className);
  expect(side.indexOf("playlist")).toBe(side.indexOf("title-block") + 2);
  expect(side.indexOf("playlist")).toBeLessThan(side.indexOf("tabs"));
  expect(side[side.indexOf("title-block") + 1]).toBe("error");
  const { box, button, list } = dom.playlist;
  expect(button.parentElement).toBe(box);
  expect(list.parentElement).toBe(box);
  expect(button.getAttribute("aria-controls")).toBe(list.id);
  expect(list.getAttribute("role")).toBe("region");
  expect(list.getAttribute("aria-label")).toBe("Videos");
  const writes = new Writes();
  const shown = () => ({ box: box.hidden, expanded: button.getAttribute("aria-expanded"), list: list.hidden });
  render(dom, start(), writes);
  expect(shown()).toEqual({ box: false, expanded: "false", list: true });
  render(dom, state({ playlist: true }), writes);
  expect(shown()).toEqual({ box: false, expanded: "true", list: false });
  // The tabs stay.
  expect(dom.tabList.hidden).toBe(false);
  render(dom, state({ manyVideos: false }), writes);
  expect(shown()).toEqual({ box: true, expanded: "false", list: true });
});

/** A pointer event `type` of the kind `pointerType`. */
const pointer = (type: string, pointerType: string, bubbles = true): PointerEvent =>
  new PointerEvent(type, { pointerType, bubbles });

test("the pointers on the player are events: a mouse moves, hovers the bar and leaves; a pointer down says its kind and if it is on a control; a finger sends no move", () => {
  const events: UiEvent[] = [];
  listen(
    dom,
    (event) => events.push(event),
    () => 7,
  );
  dom.stage.dispatchEvent(pointer("pointermove", "mouse"));
  dom.stage.dispatchEvent(pointer("pointermove", "touch"));
  dom.bar.dispatchEvent(pointer("pointerenter", "mouse", false));
  dom.bar.dispatchEvent(pointer("pointerleave", "mouse", false));
  dom.player.dispatchEvent(pointer("pointerleave", "mouse", false));
  dom.player.dispatchEvent(pointer("pointerleave", "touch", false));
  dom.centerPlay.dispatchEvent(pointer("pointerdown", "touch"));
  dom.stage.dispatchEvent(pointer("pointerdown", "pen"));
  dom.seek.dispatchEvent(pointer("pointerdown", "mouse"));
  document.dispatchEvent(pointer("pointerup", "mouse"));
  expect(events).toEqual([
    { type: "mouse move", at: 7 },
    { type: "bar hover", over: true },
    { type: "bar hover", over: false },
    { type: "mouse leave" },
    { type: "pointer down", input: "touch", control: true, at: 7 },
    { type: "pointer down", input: "mouse", control: false, at: 7 },
    // The seek bar sees its pointer first, then the player.
    { type: "drag", on: true },
    { type: "pointer down", input: "mouse", control: true, at: 7 },
    { type: "drag", on: false },
  ]);
});

/** The aula link of the bar. */
const aulaLink = (): HTMLAnchorElement => {
  const link = dom.bar.querySelector(".aula-link");
  if (!(link instanceof HTMLAnchorElement)) throw new Error("the bar has no aula link");
  return link;
};

test("the aula link of the bar opens the aula repository in a new tab, between the settings menu and the full screen button", () => {
  const links = dom.bar.querySelectorAll("a");
  expect(links).toHaveLength(1);
  const link = aulaLink();
  expect(links[0]).toBe(link);
  expect(link.getAttribute("href")).toBe(AULA_URL);
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")?.split(" ")).toEqual(expect.arrayContaining(["noopener", "noreferrer"]));
  expect(link.getAttribute("aria-label")).toBe(AULA_LINK_NAME);
  expect(link.getAttribute("title")).toBe(AULA_LINK_NAME);
  const text = link.textContent.trim();
  expect(text).toBe("aula");
  expect(AULA_LINK_NAME).toContain(text);
  expect(link.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  expect(link.previousElementSibling).toBe(dom.menu);
  expect(link.nextElementSibling).toBe(dom.fullscreen);
});

test("a click, a key and a right-click on the aula link are the link's own", () => {
  render(dom, state({ chosen: true }), new Writes());
  const events: UiEvent[] = [];
  listen(
    dom,
    (event) => events.push(event),
    () => 7,
  );
  const link = aulaLink();
  // happy-dom opens no page.
  link.addEventListener("click", (event) => event.preventDefault());
  link.click();
  expect(events).toEqual([{ type: "outside click" }]);
  events.length = 0;
  expect(press(link, " ")).toBe(false);
  expect(press(link, "k")).toBe(false);
  expect(events).toEqual([]);
  const right = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
  link.dispatchEvent(right);
  expect(right.defaultPrevented).toBe(false);
  expect(events).toEqual([]);
  const onStage = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
  dom.stage.dispatchEvent(onStage);
  expect(onStage.defaultPrevented).toBe(true);
  events.length = 0;
  link.dispatchEvent(pointer("pointerdown", "touch"));
  expect(events).toEqual([{ type: "pointer down", input: "touch", control: true, at: 7 }]);
});

test("a click on the picture, on a center button or on a tab is an event", () => {
  render(dom, state({ chosen: true }), new Writes());
  const events: UiEvent[] = [];
  listen(
    dom,
    (event) => events.push(event),
    () => 7,
  );
  dom.stage.click();
  dom.centerPlay.click();
  dom.back.click();
  dom.forward.click();
  dom.playlist.button.click();
  dom.tabs.get("chapters")?.tab.click();
  expect(events.filter((event) => event.type !== "outside click")).toEqual([
    { type: "stage click", at: 7 },
    { type: "center play click" },
    { type: "jump click", seconds: -10 },
    { type: "jump click", seconds: 10 },
    { type: "playlist click" },
    { type: "tab click", tab: "chapters" },
  ]);
});

test("a shortcut key on the page is an event, with no default action; in a control, with a modifier, or another key, it is none", () => {
  const events: UiEvent[] = [];
  listen(
    dom,
    (event) => events.push(event),
    () => 7,
  );
  expect(press(document.body, " ")).toBe(true);
  expect(press(document.body, "K")).toBe(true);
  expect(press(document.body, "ArrowLeft")).toBe(true);
  expect(press(document.body, "ArrowRight")).toBe(true);
  expect(press(document.body, "f")).toBe(true);
  expect(press(document.body, "m")).toBe(true);
  expect(press(document.body, "c")).toBe(true);
  expect(press(document.body, "x")).toBe(false);
  expect(press(dom.mute, " ")).toBe(false);
  expect(press(dom.seek, "ArrowLeft")).toBe(false);
  const control = new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true, cancelable: true });
  document.body.dispatchEvent(control);
  expect(control.defaultPrevented).toBe(false);
  expect(events).toEqual(
    [" ", "k", "arrowleft", "arrowright", "f", "m", "c"].map((key) => ({ type: "shortcut", key, at: 7 })),
  );
});

test("Left, Right, Home and End on a tab are events with no default action, and no shortcut of the player; other keys are not", () => {
  const events: UiEvent[] = [];
  listen(
    dom,
    (event) => events.push(event),
    () => 7,
  );
  const transcript = dom.tabs.get("transcript")?.tab ?? document.body;
  for (const key of ["ArrowLeft", "ArrowRight", "Home", "End"]) expect(press(transcript, key)).toBe(true);
  expect(press(transcript, "k")).toBe(false);
  expect(events).toEqual(
    ["ArrowLeft", "ArrowRight", "Home", "End"].map((key) => ({ type: "tab key", key, at: "transcript" })),
  );
});

test("the keyboard focus in the controls is an event, and so is its exit", () => {
  const events: UiEvent[] = [];
  listen(
    dom,
    (event) => events.push(event),
    () => 7,
  );
  dom.settings.focus();
  dom.settings.blur();
  expect(events).toEqual([
    { type: "focus", visible: true },
    { type: "focus", visible: false },
  ]);
});

test("a missing element of the UI is an error", () => {
  item("size:large").remove();
  expect(() => uiDom(document.body)).toThrow('the page has no [data-item="size:large"]');
});

test("the mode of the page is the `data-mode` of the root (#1214); the Appearance row says 'Auto · <mode>', and hides when the video forces a mode", () => {
  const writes = new Writes();
  const root = document.documentElement;
  const dark = { videoValues: { ...start().videoValues, mode: "dark" as const } };
  render(dom, choosing({}, dark), writes);
  expect(root.getAttribute("data-mode")).toBe("dark");
  expect(item("mode").querySelector(".value")?.textContent).toBe("Auto · Dark");
  expect(item("mode").hidden).toBe(false);
  expect(item("reset:mode").textContent).toBe("Auto: the browser's mode (Dark)");
  expect(checked()).toContain("mode:dark");
  render(dom, choosing({ mode: viewer("light") }, dark), writes);
  expect(root.getAttribute("data-mode")).toBe("light");
  expect(item("mode").querySelector(".value")?.textContent).toBe("Light");
  expect(item("mode").getAttribute("data-choice")).toBe("viewer");
  const theme = {
    narrator: "aula/aula",
    captions: { on: true, size: "medium", position: "bottom", colors: "white-on-dark" },
    pauses: { paragraphPauseSeconds: 2, sentencePauseSeconds: 1 },
    mode: "dark",
    page: { accent: { light: "#0B57D0", dark: "#8AB4F8" }, article: true, slides: true },
    background: "#0F1318",
  } as const;
  render(dom, choosing({ mode: viewer("light") }, { ...dark, video: { name: "night", theme }, look: theme }), writes);
  expect(root.getAttribute("data-mode")).toBe("dark");
  expect(item("mode").hidden).toBe(true);
});

test("the page takes the accent of the theme of the video in its mode, and the player box its background (#1157)", () => {
  const writes = new Writes();
  const root = document.documentElement;
  const accent = () => root.style.getPropertyValue("--aula-accent");
  const stage = () => dom.player.style.getPropertyValue("--aula-stage");
  // Before the build loads a video, app.css has the colours.
  render(dom, choosing({}), writes);
  expect([accent(), stage()]).toEqual(["", ""]);
  const look = {
    narrator: "aula/aula",
    captions: { on: true, size: "medium", position: "bottom", colors: "white-on-dark" },
    pauses: { paragraphPauseSeconds: 2, sentencePauseSeconds: 1 },
    mode: "viewer",
    page: { accent: { light: "#B4432C", dark: "#F0A080" }, article: true, slides: true },
    background: "#F6F1E7",
  } as const;
  const loaded = { video: { name: "paper", theme: look }, look };
  render(dom, choosing({ mode: viewer("light") }, loaded), writes);
  expect([root.getAttribute("data-mode"), accent(), stage()]).toEqual(["light", "#B4432C", "#F6F1E7"]);
  // The picture keeps its colour in the dark mode; the accent follows the mode.
  render(dom, choosing({ mode: viewer("dark") }, loaded), writes);
  expect([root.getAttribute("data-mode"), accent(), stage()]).toEqual(["dark", "#F0A080", "#F6F1E7"]);
  render(dom, choosing({}), writes);
  expect([accent(), stage()]).toEqual(["", ""]);
});

test("each setting of the table of settings has one row in its panel, with its label", () => {
  for (const [id, { label, panel: panelId }] of Object.entries(MENU_ROWS)) {
    expect(isItem(id)).toBe(true);
    if (!isItem(id)) continue;
    const element = dom.items.get(id);
    expect(element).toBeDefined();
    expect(element?.querySelector(".name")?.textContent).toBe(label);
    expect(element?.closest("[data-panel]")?.getAttribute("data-panel")).toBe(panelId);
  }
});
