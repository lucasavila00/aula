import type { Voice } from "@beff/aula";
import { beforeEach, expect, test } from "vitest";

import { uiStrings } from "aula-site";

import { AULA_URL, markup } from "../../src/markup.ts";
import type { KeptCaptions } from "../../src/parsers.ts";
import { type Choices, VIDEO, viewer } from "../../src/settings.ts";
import { Writes } from "../../src/writes.ts";
import { listen, render, type UiDom, uiDom } from "../../src/ui/render.ts";
import { start, type UiEvent, type UiState } from "../../src/ui/state.ts";

// The hand-written render of the player island (render.ts): the bar, the captions button and
// line, the banner, the toast, the context menu and the controls. The settings menu, the dialog
// of the voices and the Info dialog are React (src/pages/settings.tsx), and their tests are in
// src/pages/settings.dom.test.ts.

const ENGLISH = uiStrings("en");
const AULA_LINK_NAME = ENGLISH.controls.aulaLink;

let dom: UiDom;
beforeEach(() => {
  document.body.innerHTML = markup(ENGLISH);
  dom = uiDom(document.body);
});

/** The start state with `change`. */
const state = (change: Partial<UiState>): UiState => ({ ...start("en"), ...change });

/** The start state with the choices `choices`. */
const choosing = (choices: Partial<Choices>, change: Partial<UiState>): UiState =>
  state({ settings: { ...start("en").settings, ...choices }, ...change });

/** The start state with the viewer's captions `captions`. */
const captioned = (captions: KeptCaptions): UiState => choosing({ captions: viewer(captions) }, {});

/** An isolated page on a video that recommends Maeve, with the voice `picked` (null: "Use
 * recommended"). */
const onMaeve = (picked: Voice | null | undefined, change: Partial<UiState>): UiState => {
  const theme = {
    narrator: "phonon/maeve",
    captions: { on: true, size: "medium", colors: "white-on-dark" },
    pauses: { paragraphPauseSeconds: 2, sentencePauseSeconds: 1 },
    mode: "viewer",
    page: { accent: { light: "#0B57D0", dark: "#8AB4F8" }, article: true, slides: true },
    background: "#F6F1E7",
  } as const;
  return choosing(
    { narrator: picked == null ? VIDEO : viewer(picked) },
    {
      videoValues: { ...start("en").videoValues, narrator: "phonon/maeve" },
      video: { name: "voice-phonon", theme },
      ...change,
    },
  );
};

test("the captions off, small: the button is not pressed, and the line is small; on, large: pressed, and the line is large", () => {
  const writes = new Writes();
  render(dom, captioned({ on: false, size: "small" }), writes, ENGLISH);
  expect(dom.captions.getAttribute("aria-pressed")).toBe("false");
  expect(dom.captionLine.getAttribute("data-size")).toBe("small");
  render(dom, captioned({ on: true, size: "large" }), writes, ENGLISH);
  expect(dom.captions.getAttribute("aria-pressed")).toBe("true");
  expect(dom.captionLine.getAttribute("data-size")).toBe("large");
});

test("the mute button is pressed while muted, and the slider shows the volume", () => {
  const writes = new Writes();
  render(dom, start("en"), writes, ENGLISH);
  expect(dom.mute.getAttribute("aria-pressed")).toBe("false");
  expect(dom.volume.value).toBe("1");
  render(dom, state({ muted: true, volume: 0.35 }), writes, ENGLISH);
  expect(dom.mute.getAttribute("aria-pressed")).toBe("true");
  expect(dom.volume.value).toBe("0.35");
});

test("a click on a control of the bar is an event; a click out of the settings button is an 'outside click'", () => {
  const events: UiEvent[] = [];
  listen(
    dom,
    (event) => events.push(event),
    () => 0,
  );
  dom.settings.click();
  dom.captions.click();
  dom.mute.click();
  dom.fullscreen.click();
  expect(events).toEqual([
    { type: "settings click" },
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

test("the banner names the recommended voice and the picked voice, with its two buttons", () => {
  const writes = new Writes();
  render(dom, onMaeve("aula/aula", {}), writes, ENGLISH);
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
  render(dom, onMaeve("aula/aula", { answered: ["voice-phonon"] }), writes, ENGLISH);
  expect(dom.banner.box.hidden).toBe(true);
});

test("the notice of a slow voice (#1394): its text, its two buttons, its label and its kind, and the focus does not move", () => {
  const writes = new Writes();
  const focused = document.activeElement;
  render(dom, onMaeve(null, { slow: "phonon/maeve", told: ["phonon/maeve"] }), writes, ENGLISH);
  expect(dom.banner.box.hidden).toBe(false);
  expect(dom.banner.box.getAttribute("role")).toBe("status");
  expect(dom.banner.box.getAttribute("aria-label")).toBe("Slow voice");
  expect(dom.banner.box.dataset["kind"]).toBe("slow");
  expect(dom.banner.text.textContent).toBe("Maeve is too slow on this device. aula-voice plays without pauses.");
  expect(dom.banner.use.textContent).toBe("Use aula-voice");
  expect(dom.banner.keep.textContent).toBe("Keep Maeve");
  expect(document.activeElement).toBe(focused);
  // The banner of #1038 after it: no label, its own kind.
  render(dom, onMaeve("aula/aula", {}), writes, ENGLISH);
  expect(dom.banner.box.hasAttribute("aria-label")).toBe(false);
  expect(dom.banner.box.dataset["kind"]).toBe("recommend");
  expect(dom.banner.use.textContent).toBe("Use Maeve");
});

test("the toast shows its text, and is empty with none", () => {
  const writes = new Writes();
  render(dom, state({ toast: { id: 1, text: "The voice Hugh did not load: x: HTTP 404" } }), writes, ENGLISH);
  expect(dom.toast.textContent).toBe("The voice Hugh did not load: x: HTTP 404");
  expect(dom.toast.getAttribute("role")).toBe("alert");
  render(dom, state({}), writes, ENGLISH);
  expect(dom.toast.textContent).toBe("");
});

test("a click on the banner or on 'Cancel' is an event", () => {
  render(dom, onMaeve("aula/aula", {}), new Writes(), ENGLISH);
  const events: UiEvent[] = [];
  listen(
    dom,
    (event) => events.push(event),
    () => 0,
  );
  dom.banner.use.click();
  dom.banner.keep.click();
  dom.cancel.click();
  expect(events.filter((event) => event.type !== "outside click")).toEqual([
    { type: "banner use click" },
    { type: "banner keep click" },
    { type: "cancel click" },
  ]);
});

/** The state of a video that plays, with `changes` to its controls. */
const playingWith = (changes: Partial<UiState["controls"]>): UiState => {
  const base = start("en");
  return { ...base, chosen: true, controls: { ...base.controls, playing: true, ...changes } };
};

test("the player shows or hides its controls from the state, and names the kind of its input", () => {
  const writes = new Writes();
  render(dom, start("en"), writes, ENGLISH);
  expect(dom.player.getAttribute("data-controls")).toBe("shown");
  expect(dom.player.getAttribute("data-input")).toBe("mouse");
  render(dom, playingWith({ input: "touch" }), writes, ENGLISH);
  expect(dom.player.getAttribute("data-controls")).toBe("hidden");
  expect(dom.player.getAttribute("data-input")).toBe("touch");
  render(dom, playingWith({ input: "touch", awake: true, until: 3000, timer: true }), writes, ENGLISH);
  expect(dom.player.getAttribute("data-controls")).toBe("shown");
});

test("a move of the mouse while the controls show writes nothing to the DOM", () => {
  const writes = new Writes();
  render(dom, playingWith({ awake: true, until: 3000, timer: true }), writes, ENGLISH);
  const observer = new MutationObserver(() => undefined);
  observer.observe(document.body, { subtree: true, attributes: true, childList: true, characterData: true });
  for (let at = 100; at < 2000; at += 100)
    render(dom, playingWith({ awake: true, until: at + 3000, timer: true }), writes, ENGLISH);
  expect(observer.takeRecords()).toEqual([]);
  observer.disconnect();
});

test("the center buttons work once a video is chosen; the full screen button shows only where the browser has the API", () => {
  const writes = new Writes();
  render(dom, start("en"), writes, ENGLISH);
  expect([dom.centerPlay.disabled, dom.back.disabled, dom.forward.disabled]).toEqual([true, true, true]);
  expect(dom.fullscreen.hidden).toBe(true);
  render(dom, state({ chosen: true, canFullscreen: true }), writes, ENGLISH);
  expect([dom.centerPlay.disabled, dom.back.disabled, dom.forward.disabled]).toEqual([false, false, false]);
  expect(dom.fullscreen.hidden).toBe(false);
});

/** A pointer event `type` of the kind `pointerType`. */
const pointer = (type: string, pointerType: string, bubbles: boolean): PointerEvent =>
  new PointerEvent(type, { pointerType, bubbles });

test("the pointers on the player are events: a mouse moves, hovers the bar and leaves; a pointer down says its kind and if it is on a control; a finger sends no move", () => {
  const events: UiEvent[] = [];
  listen(
    dom,
    (event) => events.push(event),
    () => 7,
  );
  dom.stage.dispatchEvent(pointer("pointermove", "mouse", true));
  dom.stage.dispatchEvent(pointer("pointermove", "touch", true));
  dom.bar.dispatchEvent(pointer("pointerenter", "mouse", false));
  dom.bar.dispatchEvent(pointer("pointerleave", "mouse", false));
  dom.player.dispatchEvent(pointer("pointerleave", "mouse", false));
  dom.player.dispatchEvent(pointer("pointerleave", "touch", false));
  dom.centerPlay.dispatchEvent(pointer("pointerdown", "touch", true));
  dom.stage.dispatchEvent(pointer("pointerdown", "pen", true));
  dom.seek.dispatchEvent(pointer("pointerdown", "mouse", true));
  document.dispatchEvent(pointer("pointerup", "mouse", true));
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

test("the aula link of the bar is aula's mark, named aula, and opens the homepage in a new tab, between the settings button and the full screen button", () => {
  const links = dom.bar.querySelectorAll("a");
  expect(links).toHaveLength(1);
  const link = aulaLink();
  expect(links[0]).toBe(link);
  expect(link.getAttribute("href")).toBe(AULA_URL);
  expect(AULA_URL).toBe("https://lucasavila00.github.io/aula/");
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")?.split(" ")).toEqual(expect.arrayContaining(["noopener", "noreferrer"]));
  expect(link.getAttribute("aria-label")).toBe(AULA_LINK_NAME);
  expect(link.getAttribute("title")).toBe(AULA_LINK_NAME);
  // aula's mark alone (#1532): no text, one icon, named "aula" by the link.
  expect(AULA_LINK_NAME).toBe("aula");
  expect(link.textContent.trim()).toBe("");
  const icons = link.querySelectorAll("svg");
  expect(icons).toHaveLength(1);
  expect(icons[0]?.classList.contains("aula-mark")).toBe(true);
  expect(icons[0]?.getAttribute("aria-hidden")).toBe("true");
  expect(icons[0]?.getAttribute("viewBox")).toBe("0 0 32 32");
  expect(link.querySelector("style")).toBeNull();
  expect(link.previousElementSibling).toBe(dom.settings);
  expect(link.nextElementSibling).toBe(dom.fullscreen);
});

test("a click, a key and a right-click on the aula link are the link's own", () => {
  render(dom, state({ chosen: true }), new Writes(), ENGLISH);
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
  link.dispatchEvent(pointer("pointerdown", "touch", true));
  expect(events).toEqual([{ type: "pointer down", input: "touch", control: true, at: 7 }]);
});

test("a click on the picture or on a center button is an event", () => {
  render(dom, state({ chosen: true }), new Writes(), ENGLISH);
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
  expect(events.filter((event) => event.type !== "outside click")).toEqual([
    { type: "stage click", at: 7 },
    { type: "center play click" },
    { type: "jump click", seconds: -10 },
    { type: "jump click", seconds: 10 },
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

test("in another view than the player (the article: the player is hidden), a shortcut key is no event", () => {
  const events: UiEvent[] = [];
  listen(
    dom,
    (event) => events.push(event),
    () => 7,
  );
  dom.player.hidden = true;
  press(document.body, " ");
  press(document.body, "k");
  expect(events).toEqual([]);
  dom.player.hidden = false;
  press(document.body, "k");
  expect(events).toEqual([{ type: "shortcut", key: "k", at: 7 }]);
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
  dom.volume.remove();
  expect(() => uiDom(document.body)).toThrow("the page has no .controls .volume");
});

test("the mode of the page is the `data-mode` of the root (#1214)", () => {
  const writes = new Writes();
  const root = document.documentElement;
  const dark = { videoValues: { ...start("en").videoValues, mode: "dark" as const } };
  render(dom, choosing({}, dark), writes, ENGLISH);
  expect(root.getAttribute("data-mode")).toBe("dark");
  render(dom, choosing({ mode: viewer("light") }, dark), writes, ENGLISH);
  expect(root.getAttribute("data-mode")).toBe("light");
  const theme = {
    narrator: "aula/aula",
    captions: { on: true, size: "medium", colors: "white-on-dark" },
    pauses: { paragraphPauseSeconds: 2, sentencePauseSeconds: 1 },
    mode: "dark",
    page: { accent: { light: "#0B57D0", dark: "#8AB4F8" }, article: true, slides: true },
    background: "#F6F1E7",
  } as const;
  render(
    dom,
    choosing({ mode: viewer("light") }, { ...dark, video: { name: "night", theme }, look: theme }),
    writes,
    ENGLISH,
  );
  expect(root.getAttribute("data-mode")).toBe("dark");
});

test("the page takes the accent of the theme of the video in its mode, and the player box its background (#1157)", () => {
  const writes = new Writes();
  const root = document.documentElement;
  const accent = () => root.style.getPropertyValue("--aula-accent");
  const stage = () => dom.player.style.getPropertyValue("--aula-stage");
  // Before the build loads a video, app.css has the colours.
  render(dom, choosing({}, {}), writes, ENGLISH);
  expect([accent(), stage()]).toEqual(["", ""]);
  const look = {
    narrator: "aula/aula",
    captions: { on: true, size: "medium", colors: "white-on-dark" },
    pauses: { paragraphPauseSeconds: 2, sentencePauseSeconds: 1 },
    mode: "viewer",
    page: { accent: { light: "#B4432C", dark: "#F0A080" }, article: true, slides: true },
    background: "#F6F1E7",
  } as const;
  const loaded = { video: { name: "paper", theme: look }, look };
  render(dom, choosing({ mode: viewer("light") }, loaded), writes, ENGLISH);
  expect([root.getAttribute("data-mode"), accent(), stage()]).toEqual(["light", "#B4432C", "#F6F1E7"]);
  // The picture keeps its colour in the dark mode; the accent follows the mode.
  render(dom, choosing({ mode: viewer("dark") }, loaded), writes, ENGLISH);
  expect([root.getAttribute("data-mode"), accent(), stage()]).toEqual(["dark", "#F0A080", "#F6F1E7"]);
  render(dom, choosing({}, {}), writes, ENGLISH);
  expect([accent(), stage()]).toEqual(["", ""]);
});
