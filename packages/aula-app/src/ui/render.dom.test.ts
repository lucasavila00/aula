import { type Voice, voices as allVoices } from "@beff/aula-core";
import { beforeEach, expect, test } from "vitest";

import { MARKUP } from "../markup.ts";
import type { KeptCaptions, Speed } from "../parsers.ts";
import { type Choices, VIDEO, viewer } from "../settings.ts";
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
    captions: { on: true, size: "medium" },
    pauses: { paragraphPauseSeconds: 2, sentencePauseSeconds: 1 },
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
  expect(checked()).toEqual(["show:off", "size:small", "words:off", "speed:1"]);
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
  expect(checked()).toEqual(["show:on", "size:large", "words:off", "speed:1"]);
  expect(item("captions").querySelector(".value")?.textContent).toBe("On · Large");
  expect(item("captions").getAttribute("aria-label")).toBe("Captions: On · Large");
  expect(dom.captionLine.getAttribute("data-size")).toBe("large");
});

test("the speed 1.5: its item is checked, and the Speed row says '1.5×'", () => {
  render(dom, sped(1.5), new Writes());
  expect(checked()).toEqual(["show:on", "size:medium", "words:off", "speed:1.5"]);
  expect(item("speed").querySelector(".value")?.textContent).toBe("1.5×");
  expect(item("speed").getAttribute("aria-label")).toBe("Speed: 1.5×");
});

test("each row shows 'Auto · <value>' for the video's value, and the viewer's value alone with a mark; each submenu has 'Use the video's value'", () => {
  const writes = new Writes();
  const theme = {
    narrator: "phonon/maeve",
    captions: { on: false, size: "large" },
    pauses: { paragraphPauseSeconds: 2, sentencePauseSeconds: 1 },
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
  expect(checked()).toEqual(["show:off", "size:large", "words:off", "speed:1"]);
  expect(dom.captionLine.getAttribute("data-size")).toBe("large");
  expect(item("reset:captions").textContent).toBe("Use the video's value (Off)");
  expect(item("reset:speed").textContent).toBe("Use the video's value (1×)");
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
  expect(item("reset:captions").textContent).toBe("Use the video's value (Off)");
});

test("a click on 'Use the video's value' of a submenu is an event", () => {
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

test("the side column has the panels Transcript, Chapters and Videos, in this order; the head of a panel says if its list shows, and the panel folds", () => {
  const order = [...document.querySelectorAll<HTMLElement>(".side > .panel")].map((one) => one.dataset["list"]);
  expect(order).toEqual(["transcript", "chapters", "videos"]);
  const writes = new Writes();
  const head = (list: "chapters" | "transcript" | "videos") => dom.lists.get(list);
  render(dom, start(), writes);
  expect(head("transcript")?.toggle.getAttribute("aria-expanded")).toBe("true");
  expect(head("transcript")?.panel.getAttribute("data-open")).toBe("true");
  expect(head("chapters")?.toggle.getAttribute("aria-expanded")).toBe("true");
  expect(head("chapters")?.panel.getAttribute("data-open")).toBe("true");
  expect(head("videos")?.toggle.getAttribute("aria-expanded")).toBe("false");
  expect(head("videos")?.panel.getAttribute("data-open")).toBe("false");
  render(dom, state({ panels: { transcript: false, chapters: false, videos: true } }), writes);
  expect(head("transcript")?.toggle.getAttribute("aria-expanded")).toBe("false");
  expect(head("chapters")?.panel.getAttribute("data-open")).toBe("false");
  expect(head("videos")?.toggle.getAttribute("aria-expanded")).toBe("true");
});

test("the context menu shows at its point, and the Info dialog opens and closes with the state", () => {
  const writes = new Writes();
  render(dom, start(), writes);
  expect(dom.context.hidden).toBe(true);
  expect(dom.info.open).toBe(false);
  render(dom, state({ context: { x: 40, y: 30 } }), writes);
  expect(dom.context.hidden).toBe(false);
  expect(dom.context.style.getPropertyValue("--aula-context-x")).toBe("40px");
  expect(dom.context.style.getPropertyValue("--aula-context-y")).toBe("30px");
  expect(dom.contextInfo.textContent).toBe("Info");
  render(dom, state({ info: true }), writes);
  expect(dom.context.hidden).toBe(true);
  expect(dom.info.open).toBe(true);
  render(dom, start(), writes);
  expect(dom.info.open).toBe(false);
});

test("a right-click on the player opens its context menu in place of the browser's, at its point; Info, Escape, Close and the browser's close of the dialog are events", () => {
  const events: UiEvent[] = [];
  listen(
    dom,
    (event) => events.push(event),
    () => 7,
  );
  const box = dom.player.getBoundingClientRect();
  const right = new MouseEvent("contextmenu", {
    bubbles: true,
    cancelable: true,
    clientX: box.left + 40,
    clientY: box.top + 30,
  });
  dom.stage.dispatchEvent(right);
  expect(right.defaultPrevented).toBe(true);
  // In a dialog the menu is the browser's.
  const inDialog = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
  dom.info.querySelector(".build-tag")?.dispatchEvent(inDialog);
  expect(inDialog.defaultPrevented).toBe(false);
  dom.contextInfo.click();
  dom.context.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  dom.info.querySelector<HTMLElement>(".info-close")?.click();
  dom.info.dispatchEvent(new Event("close"));
  expect(events.filter((event) => event.type !== "outside click")).toEqual([
    { type: "context menu", x: 40, y: 30 },
    { type: "info click" },
    { type: "context closed" },
    { type: "info closed" },
    { type: "info closed" },
  ]);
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

test("a click on the picture, on a center button or on the head of a panel is an event", () => {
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
  dom.lists.get("videos")?.toggle.click();
  dom.lists.get("chapters")?.toggle.click();
  expect(events.filter((event) => event.type !== "outside click")).toEqual([
    { type: "stage click", at: 7 },
    { type: "center play click" },
    { type: "jump click", seconds: -10 },
    { type: "jump click", seconds: 10 },
    { type: "panel click", panel: "videos" },
    { type: "panel click", panel: "chapters" },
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
