import { voices as allVoices } from "@beff/aula-core";
import { beforeEach, expect, test } from "vitest";

import { MARKUP } from "../markup.ts";
import { Writes } from "../writes.ts";
import { listen, render, type UiDom, uiDom } from "./render.ts";
import { type ItemId, ITEMS, type Panel, start, type UiEvent, type UiState } from "./state.ts";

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

/** An isolated page on a video that recommends Maeve, with the voice `picked`. */
const onMaeve = (picked: UiState["voices"]["picked"], change: Partial<UiState> = {}): UiState =>
  state({
    voices: { picked, runnable: allVoices },
    recommended: "phonon/maeve",
    video: { name: "voice-phonon", recommended: "phonon/maeve" },
    ...change,
  });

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
  render(dom, state({ captions: { on: false, size: "small" } }), new Writes());
  expect(dom.captions.getAttribute("aria-pressed")).toBe("false");
  expect(checked()).toEqual(["show:off", "size:small"]);
  expect(item("captions").querySelector(".value")?.textContent).toBe("Off");
  expect(item("captions").getAttribute("aria-label")).toBe("Captions: Off");
  expect(item("captions").getAttribute("title")).toBe("Captions: Off");
  expect(dom.captionLine.getAttribute("data-size")).toBe("small");
});

test("the captions on, large: the button is pressed, 'On' and 'Large' are checked, and the row says 'On · Large'", () => {
  const writes = new Writes();
  render(dom, state({ captions: { on: false, size: "small" } }), writes);
  render(dom, state({ captions: { on: true, size: "large" } }), writes);
  expect(dom.captions.getAttribute("aria-pressed")).toBe("true");
  expect(checked()).toEqual(["show:on", "size:large"]);
  expect(item("captions").querySelector(".value")?.textContent).toBe("On · Large");
  expect(item("captions").getAttribute("aria-label")).toBe("Captions: On · Large");
  expect(dom.captionLine.getAttribute("data-size")).toBe("large");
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

test("the Narrator row shows only when the page runs 2 voices or more; the radio items only have aria-checked", () => {
  const writes = new Writes();
  render(dom, start(), writes);
  expect(item("narrator").hidden).toBe(true);
  render(dom, state({ voices: { picked: null, runnable: ["aula-voice", "phonon/hugh"] } }), writes);
  expect(item("narrator").hidden).toBe(false);
  render(dom, state({ voices: { picked: null, runnable: ["aula-voice"] } }), writes);
  expect(item("narrator").hidden).toBe(true);
  for (const id of ["narrator", "captions", "back"] as const) expect(item(id).hasAttribute("aria-checked")).toBe(false);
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
  listen(dom, (event) => events.push(event));
  dom.settings.click();
  item("captions").click();
  item("size:large").click();
  item("back").click();
  item("narrator").click();
  dom.captions.click();
  dom.mute.click();
  dom.fullscreen.click();
  expect(events).toEqual([
    { type: "settings click" },
    { type: "menu click", item: "captions" },
    { type: "menu click", item: "size:large" },
    { type: "menu click", item: "back" },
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
  listen(dom, (event) => events.push(event));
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
  listen(dom, (event) => events.push(event));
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
  listen(dom, (event) => events.push(event));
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
  expect(events).toEqual([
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
  render(dom, state({ voices: { picked: null, runnable: allVoices } }), writes);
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
  render(dom, onMaeve("aula-voice"), writes);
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
  render(dom, onMaeve("aula-voice"), writes);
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
  render(dom, onMaeve("aula-voice", { answered: ["voice-phonon"] }), writes);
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
  render(dom, onMaeve("aula-voice"), new Writes());
  const events: UiEvent[] = [];
  listen(dom, (event) => events.push(event));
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

test("a missing element of the UI is an error", () => {
  item("size:large").remove();
  expect(() => uiDom(document.body)).toThrow('the page has no [data-item="size:large"]');
});
