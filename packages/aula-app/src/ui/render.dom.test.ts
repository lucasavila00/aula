import { voices as allVoices } from "@beff/aula-core";
import { beforeEach, expect, test } from "vitest";

import { MARKUP } from "../markup.ts";
import { Writes } from "../writes.ts";
import { listen, render, type UiDom, uiDom } from "./render.ts";
import { type ItemId, ITEMS, start, type UiEvent, type UiState } from "./state.ts";

let dom: UiDom;
beforeEach(() => {
  document.body.innerHTML = MARKUP;
  dom = uiDom(document.body);
});

/** The start state with `change`. */
const stateWith = (change: Partial<UiState>): UiState => ({ ...start(), ...change });

/** An isolated page on a video that recommends Maeve, with the voice `picked`. */
const onMaeve = (picked: UiState["voices"]["picked"], change: Partial<UiState> = {}): UiState =>
  stateWith({
    voices: { picked, runnable: allVoices },
    recommended: "phonon/maeve",
    video: { name: "voice-phonon", recommended: "phonon/maeve" },
    ...change,
  });

/** The item `item` of the menu. */
const item = (id: ItemId): HTMLElement => dom.items.get(id) ?? document.body;

/** The ids of the checked items of the menu. */
const checked = (): ItemId[] => ITEMS.filter((id) => item(id).getAttribute("aria-checked") === "true");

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
  render(dom, stateWith({ captions: { on: false, size: "small" } }), new Writes());
  expect(dom.captions.getAttribute("aria-pressed")).toBe("false");
  expect(checked()).toEqual(["show:off", "size:small"]);
  expect(dom.captionRow.querySelector(".value")?.textContent).toBe("Off");
  expect(dom.captionRow.getAttribute("aria-label")).toBe("Captions: Off");
  expect(dom.captionRow.getAttribute("title")).toBe("Captions: Off");
  expect(dom.captionLine.getAttribute("data-size")).toBe("small");
});

test("the captions on, large: the button is pressed, 'On' and 'Large' are checked, and the row says 'On · Large'", () => {
  const writes = new Writes();
  render(dom, stateWith({ captions: { on: false, size: "small" } }), writes);
  render(dom, stateWith({ captions: { on: true, size: "large" } }), writes);
  expect(dom.captions.getAttribute("aria-pressed")).toBe("true");
  expect(checked()).toEqual(["show:on", "size:large"]);
  expect(dom.captionRow.querySelector(".value")?.textContent).toBe("On · Large");
  expect(dom.captionRow.getAttribute("aria-label")).toBe("Captions: On · Large");
  expect(dom.captionLine.getAttribute("data-size")).toBe("large");
});

test("the Narrator row shows the setting: 'Auto · <recommended>', or the name of the picked voice", () => {
  const writes = new Writes();
  render(dom, onMaeve(null), writes);
  expect(dom.narratorRow.hidden).toBe(false);
  expect(dom.narratorRow.querySelector(".value")?.textContent).toBe("Auto · Maeve");
  expect(dom.narratorRow.getAttribute("aria-label")).toBe("Narrator: Auto · Maeve");
  expect(dom.narratorRow.getAttribute("title")).toBe("Narrator: Auto · Maeve");
  render(dom, onMaeve("phonon/hugh"), writes);
  expect(dom.narratorRow.getAttribute("aria-label")).toBe("Narrator: Hugh");
  // The longest name: the full text is in the name and the tooltip of the row.
  render(dom, onMaeve("phonon/elodie-rose"), writes);
  expect(dom.narratorRow.querySelector(".value")?.textContent).toBe("Elodie-Rose");
  expect(dom.narratorRow.getAttribute("title")).toBe("Narrator: Elodie-Rose");
  render(dom, stateWith({ voices: { picked: null, runnable: allVoices } }), writes);
  expect(dom.narratorRow.getAttribute("aria-label")).toBe("Narrator: Auto · aula-voice");
});

test("a page that runs one voice has no Narrator row", () => {
  render(dom, stateWith({ voices: { picked: null, runnable: ["aula-voice"] } }), new Writes());
  expect(dom.narratorRow.hidden).toBe(true);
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
  render(dom, stateWith({ toast: { id: 1, text: "The voice Hugh did not load: x: HTTP 404" } }), writes);
  expect(dom.toast.textContent).toBe("The voice Hugh did not load: x: HTTP 404");
  expect(dom.toast.getAttribute("role")).toBe("alert");
  render(dom, stateWith({}), writes);
  expect(dom.toast.textContent).toBe("");
});

test("a click on the captions button or on an item of the Captions submenu is an event; a click on 'Back' is none", () => {
  const events: UiEvent[] = [];
  listen(dom, (event) => events.push(event));
  dom.captions.click();
  item("size:large").click();
  item("show:off").click();
  dom.menu.querySelector<HTMLElement>(".back")?.click();
  expect(events).toEqual([
    { type: "captions click" },
    { type: "menu click", item: "size:large" },
    { type: "menu click", item: "show:off" },
  ]);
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
  expect(events).toEqual([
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
