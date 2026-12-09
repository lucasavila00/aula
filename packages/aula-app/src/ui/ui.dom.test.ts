import { beforeEach, expect, test } from "vitest";

import { MARKUP } from "../markup.ts";
import { readSetting, SETTINGS, type SettingStore } from "../settings.ts";
import { Page } from "../view.ts";
import { browserEdge, type FullscreenDocument } from "./edge.ts";
import { listen, type UiDom, uiDom } from "./render.ts";
import { start } from "./state.ts";
import { createUi, type Ui } from "./ui.ts";

/** A store in memory, as `localStorage`. */
const memory = (): SettingStore & { entries: Map<string, string> } => {
  const entries = new Map<string, string>();
  return {
    entries,
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => {
      entries.set(key, value);
    },
    removeItem: (key) => {
      entries.delete(key);
    },
  };
};

beforeEach(() => {
  document.body.innerHTML = MARKUP;
});

/** What the edge of a test did: the output levels, the opens of the dialog of the voices, and the
 * calls of the full screen API. */
interface Done {
  levels: number[];
  voices: number;
  screen: string[];
}

/** The full screen API of a document, as a plain fake: `element` is in full screen. */
const screen = (done: Done, element: Element | null): FullscreenDocument => ({
  fullscreenElement: element,
  exitFullscreen: () => {
    done.screen.push("exit");
    return Promise.resolve();
  },
});

/** A UI on a new page with the store `settings`, as the app makes it: it reads the kept captions
 * one time. The edge is the browser's on happy-dom, with plain fakes for the sound, the dialog of
 * the voices and the full screen API. */
const open = (
  settings: SettingStore,
  done: Done = { levels: [], voices: 0, screen: [] },
  full: Element | null = null,
): Ui => {
  document.body.innerHTML = MARKUP;
  const dom: UiDom = uiDom(document.body);
  // happy-dom has no full screen API.
  Object.defineProperty(dom.player, "requestFullscreen", {
    configurable: true,
    value: () => {
      done.screen.push("request");
      return Promise.resolve();
    },
  });
  const edge = browserEdge(screen(done, full), dom, settings, {
    volume: (level) => {
      done.levels.push(level);
    },
    voices: () => {
      done.voices += 1;
    },
  });
  const ui = createUi(dom, edge, start());
  listen(dom, (event) => {
    ui.send(event);
  });
  ui.send({ type: "kept", captions: readSetting(settings, SETTINGS.captions) });
  return ui;
};

const button = (): HTMLElement => document.body.querySelector<HTMLElement>(".controls .captions") ?? document.body;
const menuItem = (id: string): HTMLElement =>
  document.body.querySelector<HTMLElement>(`[data-item="${id}"]`) ?? document.body;
const rowValue = (): string | null | undefined =>
  document.body.querySelector("[data-open=captions] .value")?.textContent;

test("a click on the captions button keeps the setting; a click back to the default removes its key", () => {
  const store = memory();
  const ui = open(store);
  button().click();
  expect(ui.state.captions).toEqual({ on: false, size: "medium" });
  expect(button().getAttribute("aria-pressed")).toBe("false");
  expect(store.entries.get(SETTINGS.captions.key)).toBe('{"on":false,"size":"medium"}');
  button().click();
  expect(store.entries.has(SETTINGS.captions.key)).toBe(false);
});

test("a new page on the same store shows the kept captions: off, and their size", () => {
  const store = memory();
  open(store);
  menuItem("size:large").click();
  button().click();
  const ui = open(store);
  expect(ui.state.captions).toEqual({ on: false, size: "large" });
  expect(button().getAttribute("aria-pressed")).toBe("false");
  expect(rowValue()).toBe("Off");
  button().click();
  expect(rowValue()).toBe("On · Large");
  expect(document.body.querySelector(".stage .caption")?.getAttribute("data-size")).toBe("large");
});

test("the page hides the caption line while the captions are off, and shows the text of the frame when they are on", () => {
  const store = memory();
  const page = new Page(document, { settings: store });
  page.send({ type: "kept", captions: readSetting(store, SETTINGS.captions) });
  const line = page.captionLine;
  page.caption("A dot appears.");
  expect(line.hidden).toBe(false);
  expect(line.textContent).toBe("A dot appears.");
  button().click();
  expect(line.hidden).toBe(true);
  // A frame while they are off shows nothing.
  page.caption("Then a line.");
  expect(line.hidden).toBe(true);
  // "On" of the menu shows the text of the last frame.
  menuItem("show:on").click();
  expect(line.hidden).toBe(false);
  expect(line.textContent).toBe("Then a line.");
  // No caption at this frame: the line hides.
  page.caption(null);
  expect(line.hidden).toBe(true);
});

const settingsButton = (): HTMLElement => document.body.querySelector<HTMLElement>(".settings-button") ?? document.body;
const focused = (): string | null | undefined =>
  document.activeElement === settingsButton() ? "settings" : document.activeElement?.getAttribute("data-item");
const press = (key: string): void => {
  document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
};

test("the keyboard alone opens the settings menu, turns the captions off there and closes it, with the focus on each step", () => {
  const ui = open(memory());
  ui.send({ type: "voice setting", choice: { picked: null, runnable: ["aula-voice", "phonon/hugh"] } });
  settingsButton().focus();
  // Enter on a button is a click: the menu opens on its first row.
  settingsButton().click();
  expect(settingsButton().getAttribute("aria-expanded")).toBe("true");
  expect(focused()).toBe("narrator");
  press("End");
  expect(focused()).toBe("captions");
  expect(menuItem("captions").getAttribute("aria-haspopup")).toBe("menu");
  menuItem("captions").click();
  expect(document.body.querySelector(".settings-menu")?.getAttribute("aria-label")).toBe("Captions");
  expect(focused()).toBe("show:on");
  expect(menuItem("show:on").getAttribute("aria-checked")).toBe("true");
  press("ArrowUp");
  expect(focused()).toBe("show:off");
  menuItem("show:off").click();
  expect(menuItem("show:off").getAttribute("aria-checked")).toBe("true");
  expect(menuItem("show:on").getAttribute("aria-checked")).toBe("false");
  press("Escape");
  expect(settingsButton().getAttribute("aria-expanded")).toBe("false");
  expect(focused()).toBe("settings");
  // The captions button and "Show" are one setting.
  expect(button().getAttribute("aria-pressed")).toBe("false");
});

test("Left goes back to the Captions row; Up on the settings button opens the menu on its last row; a click out of the menu closes it", () => {
  const ui = open(memory());
  settingsButton().focus();
  press("ArrowUp");
  expect(focused()).toBe("captions");
  press("ArrowRight");
  expect(focused()).toBe("show:on");
  press("ArrowLeft");
  expect(focused()).toBe("captions");
  expect(ui.state.menu).toEqual({ open: true, panel: "main" });
  document.body.querySelector<HTMLElement>(".chapters")?.click();
  expect(ui.state.menu).toEqual({ open: false });
  expect(settingsButton().getAttribute("aria-expanded")).toBe("false");
});

test("the Narrator row closes the menu and opens the dialog of the voices", () => {
  const done: Done = { levels: [], voices: 0, screen: [] };
  const ui = open(memory(), done);
  ui.send({ type: "voice setting", choice: { picked: null, runnable: ["aula-voice", "phonon/hugh"] } });
  settingsButton().click();
  menuItem("narrator").click();
  expect(done.voices).toBe(1);
  expect(settingsButton().getAttribute("aria-expanded")).toBe("false");
});

test("the mute button and the volume slider set the output level; the mute button shows the state", () => {
  const done: Done = { levels: [], voices: 0, screen: [] };
  open(memory(), done);
  const mute = document.body.querySelector<HTMLElement>(".mute") ?? document.body;
  const slider = document.body.querySelector<HTMLInputElement>(".volume");
  if (!slider) throw new Error("no slider");
  slider.value = "0.5";
  slider.dispatchEvent(new Event("input", { bubbles: true }));
  mute.click();
  expect(mute.getAttribute("aria-pressed")).toBe("true");
  mute.click();
  mute.click();
  // A move of the slider turns the sound on.
  slider.value = "0.8";
  slider.dispatchEvent(new Event("input", { bubbles: true }));
  expect(mute.getAttribute("aria-pressed")).toBe("false");
  expect(done.levels).toEqual([0.5, 0, 0.5, 0, 0.8]);
});

test("the full screen button puts the player in full screen, and takes it out", () => {
  const done: Done = { levels: [], voices: 0, screen: [] };
  open(memory(), done);
  document.body.querySelector<HTMLElement>(".fullscreen")?.click();
  open(memory(), done, document.body);
  document.body.querySelector<HTMLElement>(".fullscreen")?.click();
  expect(done.screen).toEqual(["request", "exit"]);
});

test("the Narrator row of the page shows the setting of the voice: 'Auto · <recommended>', or the name of the voice", () => {
  const page = new Page(document, { settings: memory() });
  const row = menuItem("narrator");
  const runnable = ["aula-voice", "phonon/hugh", "phonon/elodie-rose"] as const;
  page.voiceSetting({ picked: null, runnable: ["aula-voice"] });
  expect(row.hidden).toBe(true);
  for (const [picked, value] of [
    [null, "Auto · aula-voice"],
    ["phonon/hugh", "Hugh"],
    ["phonon/elodie-rose", "Elodie-Rose"],
  ] as const) {
    page.voiceSetting({ picked, runnable });
    expect(row.hidden).toBe(false);
    expect(row.querySelector(".value")?.textContent).toBe(value);
    expect(row.getAttribute("aria-label")).toBe(`Narrator: ${value}`);
    expect(row.getAttribute("title")).toBe(`Narrator: ${value}`);
  }
});

test("the Narrator row of the page opens the dialog of the voices", () => {
  const page = new Page(document, { settings: memory() });
  page.voiceSetting({ picked: "phonon/hugh", runnable: ["aula-voice", "phonon/hugh"] });
  settingsButton().click();
  menuItem("narrator").click();
  expect(page.voiceDialog.open).toBe(true);
  expect(settingsButton().getAttribute("aria-expanded")).toBe("false");
});
