import { createStore } from "@tanstack/store";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";

import { pageShell, REACT } from "../fixtures/page.ts";
import { type Offered, offeredNarrators } from "../../src/host-data.ts";
import { markup } from "../../src/markup.ts";
import { PlayerControls } from "../../src/pages/settings.tsx";
import { readSettings, SETTINGS, type SettingStore, type VideoTheme } from "../../src/settings.ts";
import { commit } from "../../src/pages/mount.tsx";
import { focusPlayer, Page } from "../../src/view.ts";
import type { LockWindow } from "../../src/fill-screen.ts";
import { uiStrings } from "../../src/ui-catalog/index.ts";
import { browserEdge, type FullscreenDocument, type Outside } from "../../src/ui/edge.ts";
import { listen, uiDom } from "../../src/ui/render.ts";
import { AWAKE_MS, rowShown, prebuiltVoice, setting, TURN_MS, type UiEvent } from "../../src/ui/state.ts";
import { CATALOG, spokenBy, started } from "../fixtures/catalog.ts";
import { createUi, type Ui } from "../../src/ui/ui.ts";

const ENGLISH = uiStrings("en");
const TURN_TEXT = ENGLISH.toast.turnDevice;

/** A store in memory, as `localStorage`. */
const memory = (): SettingStore & { entries: Map<string, string> } => {
  const entries = new Map<string, string>();
  return {
    entries,
    getItem: (key) => {
      const value = entries.get(key);
      return value == null ? null : value;
    },
    setItem: (key, value) => {
      entries.set(key, value);
    },
    removeItem: (key) => {
      entries.delete(key);
    },
  };
};

/** The fields of the theme of a video with the default captions. */
const THEME: VideoTheme = {
  captions: { on: true, size: "medium", colors: "white-on-dark" },
  pauses: { paragraphPauseSeconds: 2, sentencePauseSeconds: 1 },
};

/** The prebuilt voices of a video that starts with Maeve. */
const MAEVE: Offered = { initial: "phonon/maeve", prebuilt: spokenBy("en") };

/** What the app and the page give the UI, as plain fakes on the store `settings`. They record what
 * the UI asks: the calls of the voice, the output levels and the calls of the full screen API. They
 * keep the timers, for the test to end. */
const fakeEdge = (settings: SettingStore) => {
  const calls: string[] = [];
  const timers: { ms: number; run: () => void }[] = [];
  const levels: number[] = [];
  const screen: string[] = [];
  /** The page's clock, in milliseconds: the test moves it. */
  const clock = { now: 0 };
  /** The calls of the player: "toggle", and "jump <seconds>". */
  const player: string[] = [];
  /** The window of the orientation lock: a phone held upright with no lock method, by default. */
  const window: { current: LockWindow } = {
    current: { innerWidth: 360, innerHeight: 740, screen: { orientation: { type: "portrait-primary" } } },
  };
  const outside: Outside = {
    settings,
    expect: (voice) => {
      calls.push(`expect ${voice}`);
    },
    useVoice: (voice) => {
      calls.push(`use ${voice}`);
    },
    useSpeed: (speed) => {
      calls.push(`speed ${String(speed)}`);
    },
    useTuning: (tuning) => {
      calls.push(`tune ${JSON.stringify(tuning)}`);
    },
  };
  return { outside, calls, timers, levels, screen, clock, player, window };
};
type Fake = ReturnType<typeof fakeEdge>;

/** The full screen API of a document, as a plain fake: `element` is in full screen. */
const fullscreenOf = (fake: Fake, element: Element | null | undefined): FullscreenDocument => ({
  fullscreenElement: element == null ? null : element,
  exitFullscreen: () => {
    fake.screen.push("exit");
    return Promise.resolve();
  },
  get activeElement() {
    return document.activeElement;
  },
  get defaultView() {
    return fake.window.current;
  },
});

beforeEach(() => {
  document.body.innerHTML = markup(ENGLISH);
});

/** The React root of the settings menu and its dialogs on the page `open` made (the last one). */
let mounted: Root | null | undefined = null;

/** Unmounts the settings menu and its dialogs. */
const unmountDialogs = (): void => {
  mounted?.unmount();
  mounted = null;
};

afterEach(() => {
  unmountDialogs();
});

/** Renders the settings menu and its dialogs (src/pages/settings.tsx) with `props` on the page, in
 * the player box, as the app's React part does. No provider: the props carry the shell. */
const mountDialogs = (props: Parameters<typeof PlayerControls>[0]): void => {
  const container = document.createElement("div");
  document.body.append(container);
  mounted = createRoot(container);
  const root = mounted;
  flushSync(() => {
    root.render(createElement(PlayerControls, props));
  });
};

/** Opens a video with the prebuilt voices `offered`, as the app does, with the choice that `store` keeps. */
const offer = (ui: { send: (event: UiEvent) => void }, store: SettingStore, offered: Offered): void => {
  ui.send({ type: "offer narrators", offered, narrator: readSettings(store, offered.prebuilt).narrator });
};

/** A UI on a new page with `fake`, as the app makes it: it reads the kept settings one time. The
 * edge is the browser's on happy-dom, with the fakes. `full` is the element in full screen;
 * `offered`, the voices of a prebuilt page. */
const open = (fake: Fake, full: Element | null | undefined, offered?: Offered | null | undefined): Ui => {
  unmountDialogs();
  document.body.innerHTML = markup(ENGLISH);
  const dom = uiDom(document.body);
  // happy-dom has no full screen API.
  Object.defineProperty(dom.player, "requestFullscreen", {
    configurable: true,
    value: () => {
      fake.screen.push("request");
      return Promise.resolve();
    },
  });
  const edge = browserEdge(fullscreenOf(fake, full), dom, fake.outside, {
    volume: (level) => {
      fake.levels.push(level);
    },
    after: (ms, then) => {
      fake.timers.push({ ms, run: then });
    },
    now: () => fake.clock.now,
    toggle: () => {
      fake.player.push("toggle");
    },
    jump: (seconds) => {
      fake.player.push(`jump ${String(seconds)}`);
    },
    // The page's own focus in the player: React commits the new state, then the element gets it.
    focus: (target) => {
      focusPlayer(dom.player, target, commit);
    },
  });
  const ui = createUi(dom, edge, started("en"));
  // Each event shows its new state at once, as the hand-written render did: React shows the menu
  // and its dialogs from the same store, in a flush.
  const send = (event: UiEvent): void => {
    flushSync(() => {
      ui.send(event);
    });
  };
  listen(dom, send, () => fake.clock.now);
  const main = document.body.querySelector<HTMLElement>("main") ?? document.body;
  // Only the shell that the dialogs declare.
  mountDialogs({
    shell: {
      mounts: { main, player: dom.player, dialogs: dom.player.querySelector<HTMLElement>(".dialogs") ?? main },
      strings: uiStrings("en"),
      build: { voice: createStore<string | null | undefined>("aula/george") },
      ui: { state: ui.store, send },
    },
  });
  const { settings } = fake.outside;
  send({
    type: "kept",
    settings: readSettings(settings, []),
  });
  if (offered != null) offer({ send }, settings, offered);
  return {
    store: ui.store,
    get state() {
      return ui.state;
    },
    send,
  };
};

const button = (): HTMLElement => document.body.querySelector<HTMLElement>(".controls .captions") ?? document.body;
const menuItem = (id: string): HTMLElement =>
  document.body.querySelector<HTMLElement>(`[data-item="${id}"]`) ?? document.body;

/** Puts `text` in the number field `field` as a browser does: the field's own value setter (React
 * tracks the property's), then an `input` event, which is an `InputEvent` with an `inputType` for
 * typed text and a plain `Event` for a step (the stepper, an arrow key or the wheel). */
const putIn = (field: HTMLInputElement, text: string, typed: boolean): void => {
  flushSync(() => {
    field.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, text);
    field.dispatchEvent(
      typed
        ? new InputEvent("input", { bubbles: true, inputType: "insertText", data: text })
        : new Event("input", { bubbles: true }),
    );
  });
};

/** The viewer types `text` in the number field `field`. */
const typeIn = (field: HTMLInputElement, text: string): void => {
  putIn(field, text, true);
};

/** The viewer leaves the field `field`. */
const leave = (field: HTMLInputElement): void => {
  flushSync(() => {
    field.blur();
  });
};
const rowValue = (): string | null | undefined =>
  document.body.querySelector("[data-open=captions] .value")?.textContent;
/** The value of the row `id` of the menu, and its choice (the video's or the viewer's). */
const menuRow = (id: string): { value: string | null | undefined; choice: string | null | undefined } => ({
  value: document.body.querySelector(`[data-open=${id}] .value`)?.textContent,
  choice: document.body.querySelector(`[data-open=${id}]`)?.getAttribute("data-choice"),
});
const settingsButton = (): HTMLElement => document.body.querySelector<HTMLElement>(".settings-button") ?? document.body;
/** The open dialog of the player: the voices or Info. A dialog that closes stays for its transition. */
const dialog = (): HTMLElement | null | undefined =>
  document.body.querySelector<HTMLElement>(".dialogs [role=dialog]:not([data-closed])");
/** Escape in the open dialog. */
const escape = (): void => {
  flushSync(() => {
    dialog()?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  });
};
/** The list of the dialog of the voices: the Narrator row opens it when it is closed. */
const voicesList = (): HTMLElement => {
  if (dialog() == null) {
    settingsButton().click();
    menuItem("narrator").click();
  }
  const list = dialog()?.querySelector<HTMLElement>(".voices-list");
  if (list == null) throw new Error("the dialog of the voices is not open");
  return list;
};
/** The row of the dialog of the voices whose name is `name`. */
const voiceRow = (name: string): HTMLElement =>
  voicesList().querySelector<HTMLElement>(`[aria-label="${name}"]`) ?? document.body;
/** The name of the current row of the dialog. */
const currentVoice = (): string | null | undefined =>
  voicesList().querySelector("[aria-current=true]")?.getAttribute("aria-label");
const toast = (): string | null | undefined => document.body.querySelector(".toast")?.textContent;
/** The result of a download that the test ended goes to the UI: through its `then`, a
 * few microtasks. */
const settled = async (): Promise<void> => {
  for (let hop = 0; hop < 10; hop += 1) await Promise.resolve();
};

// The file of the dialogs loads with the first menu: after it, a dialog opens at the click.
beforeAll(async () => {
  open(fakeEdge(memory()), null, MAEVE);
  settingsButton().click();
  menuItem("narrator").click();
  await vi.waitFor(() => {
    if (dialog() == null) throw new Error("the dialog of the voices is not open");
  });
  unmountDialogs();
});

test("a click on the captions button keeps the viewer's value, even the video's own; 'Auto: the video's value' removes its key", () => {
  const store = memory();
  const ui = open(fakeEdge(store), null);
  expect(rowValue()).toBe("Auto · On · Medium");
  button().click();
  expect(setting(ui.state, "captions")).toEqual({ on: false, size: "medium" });
  expect(button().getAttribute("aria-pressed")).toBe("false");
  expect(store.entries.get(SETTINGS.captions.key)).toBe('{"on":false,"size":"medium"}');
  expect(rowValue()).toBe("Off");
  button().click();
  expect(store.entries.get(SETTINGS.captions.key)).toBe('{"on":true,"size":"medium"}');
  expect(rowValue()).toBe("On · Medium");
  menuItem("captions").click();
  menuItem("reset:captions").click();
  expect(store.entries.has(SETTINGS.captions.key)).toBe(false);
  expect(rowValue()).toBe("Auto · On · Medium");
});

test("the captions with no key are the video's value: the captions of its theme, on the caption line too", () => {
  const store = memory();
  const ui = open(fakeEdge(store), null);
  ui.send({
    type: "video",
    name: "quiet",
    theme: {
      captions: { on: false, size: "large", colors: "white-on-dark" },
      pauses: { paragraphPauseSeconds: 2, sentencePauseSeconds: 1 },
    },
  });
  expect(rowValue()).toBe("Auto · Off");
  expect(button().getAttribute("aria-pressed")).toBe("false");
  // A kept value is the viewer's, whatever the theme says; the reset goes back to the theme's.
  button().click();
  expect(rowValue()).toBe("On · Large");
  const again = open(fakeEdge(store), null);
  again.send({
    type: "video",
    name: "quiet",
    theme: {
      captions: { on: false, size: "large", colors: "white-on-dark" },
      pauses: { paragraphPauseSeconds: 2, sentencePauseSeconds: 1 },
    },
  });
  expect(setting(again.state, "captions")).toEqual({ on: true, size: "large" });
  menuItem("captions").click();
  menuItem("reset:captions").click();
  expect(setting(again.state, "captions")).toEqual({ on: false, size: "large" });
  expect(store.entries.size).toBe(0);
});

test("the caption colours (#1159): the theme's with no key; a pick keeps the viewer's value for a new page; 'Auto: the video's value' removes its key", () => {
  const store = memory();
  const lowered = {
    type: "video",
    name: "credits",
    theme: {
      captions: { on: true, size: "medium", colors: "yellow-on-dark" },
      pauses: { paragraphPauseSeconds: 2, sentencePauseSeconds: 1 },
    },
  } as const;
  const ui = open(fakeEdge(store), null);
  // Before the build loads a video: the defaults, white on dark, with no position row (#1356).
  expect(document.body.querySelector('[data-item="position"]')).toBeNull();
  expect(menuRow("colors")).toEqual({ value: "Auto · White on dark", choice: "video" });
  ui.send(lowered);
  expect(menuRow("colors")).toEqual({ value: "Auto · Yellow on dark", choice: "video" });
  menuItem("colors").click();
  menuItem("colors:white-on-dark").click();
  expect(store.entries.get("aula.captions.colors")).toBe('{"colors":"white-on-dark"}');
  // A new page on the same store: the viewer's values win over the theme's.
  const again = open(fakeEdge(store), null);
  again.send(lowered);
  expect(menuRow("colors")).toEqual({ value: "White on dark", choice: "viewer" });
  menuItem("colors").click();
  menuItem("reset:colors").click();
  expect(store.entries.size).toBe(0);
  expect(setting(again.state, "captionColors")).toBe("yellow-on-dark");
});

test("a pick of a speed in the menu plays at it and keeps it; a new page on the same store has it; 'Auto: the video's value' removes the key", () => {
  const store = memory();
  const fake = fakeEdge(store);
  const ui = open(fake, null);
  expect(menuItem("speed").querySelector(".value")?.textContent).toBe("Auto · 1×");
  menuItem("speed").click();
  expect(document.body.querySelector(".settings-menu")?.getAttribute("aria-label")).toBe("Speed");
  expect(menuItem("speed:1").getAttribute("aria-checked")).toBe("true");
  menuItem("speed:1.75").click();
  expect(setting(ui.state, "speed")).toBe(1.75);
  expect(fake.calls).toEqual(["speed 1.75"]);
  expect(menuItem("speed:1.75").getAttribute("aria-checked")).toBe("true");
  expect(menuItem("speed:1").getAttribute("aria-checked")).toBe("false");
  expect(store.entries.get(SETTINGS.speed.key)).toBe('{"speed":1.75}');
  const again = open(fakeEdge(store), null);
  expect(setting(again.state, "speed")).toBe(1.75);
  expect(menuItem("speed").querySelector(".value")?.textContent).toBe("1.75×");
  menuItem("speed").click();
  menuItem("speed:1").click();
  expect(store.entries.get(SETTINGS.speed.key)).toBe('{"speed":1}');
  menuItem("reset:speed").click();
  expect(store.entries.has(SETTINGS.speed.key)).toBe(false);
  expect(setting(again.state, "speed")).toBe(1);
  expect(menuItem("speed").querySelector(".value")?.textContent).toBe("Auto · 1×");
});

test("a new page on the same store shows the kept captions: off, and their size", () => {
  const store = memory();
  open(fakeEdge(store), null);
  menuItem("size:large").click();
  button().click();
  const ui = open(fakeEdge(store), null);
  expect(setting(ui.state, "captions")).toEqual({ on: false, size: "large" });
  expect(button().getAttribute("aria-pressed")).toBe("false");
  expect(rowValue()).toBe("Off");
  button().click();
  expect(rowValue()).toBe("On · Large");
});

test("a pick keeps the voice; a new page on the same store starts with it, and shows it with the captions", () => {
  const store = memory();
  const fake = fakeEdge(store);
  const { calls } = fake;
  open(fake, null, MAEVE);
  voiceRow("George (male)").click();
  menuItem("size:small").click();
  expect(JSON.parse(store.entries.get(SETTINGS.narrator.key) ?? "null")).toEqual({ narrator: "aula/george" });
  expect(calls).toEqual(["expect aula/george", "use aula/george"]);
  const again = fakeEdge(store);
  const ui = open(again, null, MAEVE);
  expect(prebuiltVoice(ui.state)).toBe("aula/george");
  expect(again.calls).toEqual([]);
  expect(currentVoice()).toBe("George (male)");
  expect(document.body.querySelector("[data-open=narrator] .value")?.textContent).toBe("George");
  expect(rowValue()).toBe("On · Small");
  // Back to the video's values: each key goes.
  voiceRow("Use initial (Maeve)").click();
  menuItem("reset:captions").click();
  expect(store.entries.size).toBe(0);
  expect(document.body.querySelector("[data-open=narrator] .value")?.textContent).toBe("Auto · Maeve");
  expect(rowValue()).toBe("Auto · On · Medium");
});

test("kept values that do not parse here: each setting is its default, with no toast, and the keys stay", () => {
  const store = memory();
  const values = ['{"voices":["hugh"]}', '{"narrator":"phonon/nobody"}'];
  for (const value of values) {
    store.setItem(SETTINGS.narrator.key, value);
    store.setItem(SETTINGS.captions.key, '{"on":false,"size":"huge"}');
    const ui = open(fakeEdge(store), null, MAEVE);
    expect(prebuiltVoice(ui.state)).toBe("phonon/maeve");
    expect(setting(ui.state, "captions")).toEqual({ on: true, size: "medium" });
    expect(toast()).toBe("");
    expect(currentVoice()).toBe("Use initial (Maeve)");
    expect(store.entries.get(SETTINGS.narrator.key)).toBe(value);
    expect(store.entries.get(SETTINGS.captions.key)).toBe('{"on":false,"size":"huge"}');
  }
});

/** The fake edge of a `Page` on the store `settings`, with its settings menu and dialogs. */
const pageOn = (settings: SettingStore): Page => {
  unmountDialogs();
  const { page, shell } = pageShell({}, fakeEdge(settings).outside, [], "en");
  // Each event shows its new state at once, as in `open`.
  const sent = page.send.bind(page);
  page.send = (event) => {
    flushSync(() => {
      sent(event);
    });
  };
  mountDialogs({ shell });
  page.mounted(REACT);
  return page;
};

test("the keys: Down from the Captions row is the Narrator row; it opens the dialog of the voices in the player box; Escape and a pick close it", () => {
  const store = memory();
  const page = pageOn(store);
  page.send({
    type: "kept",
    settings: readSettings(store, []),
  });
  offer(page, store, MAEVE);
  // Enter on the settings button is a click on it: the menu opens on the Captions row.
  page.settings.click();
  press("ArrowDown");
  const row = document.body.querySelector<HTMLElement>("[data-open=narrator]");
  expect(document.activeElement).toBe(row);
  expect(row?.getAttribute("aria-label")).toBe("Narrator: Auto · Maeve");
  row?.click();
  expect(dialog()?.closest(".player")).toBe(page.box);
  expect(page.settings.getAttribute("aria-expanded")).toBe("false");
  expect(currentVoice()).toBe("Use initial (Maeve)");
  escape();
  expect(page.ui.state.dialog).toBe(false);
  expect(dialog()).toBeNull();
  // A pick closes the dialog.
  voiceRow("George (male)").click();
  expect(dialog()).toBeNull();
});

/** A caption block of `text` from second `at` to the next, with no word times. */
const captionBlock = (at: number, text: string) => ({
  start: { sample: at, seconds: at },
  end: { sample: at + 1, seconds: at + 1 },
  from: at * 60,
  to: at * 60 + 60,
  lines: [text],
  shape: new Int32Array(),
  words: text.split(" ").map((word) => ({ text: word })),
});

test("the live region of the caption says nothing while the captions are off, and the text of the frame when they are on", () => {
  const store = memory();
  const page = pageOn(store);
  page.send({
    type: "kept",
    settings: readSettings(store, []),
  });
  page.transcript([
    {
      title: "One",
      start: 0,
      blocks: [captionBlock(0, "A dot appears."), captionBlock(1, "Then a line.")],
      timed: true,
    },
  ]);
  const line = page.captionText;
  expect(line.getAttribute("aria-live")).toBe("polite");
  page.caption({ chapter: 0, block: 0, word: -1 });
  expect(line.textContent).toBe("A dot appears.");
  button().click();
  expect(line.textContent).toBe("");
  // A frame while they are off says nothing.
  page.caption({ chapter: 0, block: 1, word: -1 });
  expect(line.textContent).toBe("");
  // "On" of the menu says the text of the last frame.
  menuItem("show:on").click();
  expect(line.textContent).toBe("Then a line.");
  // No caption at this frame: nothing.
  page.caption(null);
  expect(line.textContent).toBe("");
});

const focused = (): string | null | undefined =>
  document.activeElement === settingsButton() ? "settings" : document.activeElement?.getAttribute("data-item");
const press = (key: string): void => {
  document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
};
test("the keyboard alone opens the settings menu, turns the captions off there and closes it, with the focus on each step", () => {
  open(fakeEdge(memory()), null);
  settingsButton().focus();
  // Enter on a button is a click: the menu opens on its first row.
  settingsButton().click();
  expect(settingsButton().getAttribute("aria-expanded")).toBe("true");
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

/** The name of the settings menu: the name of the panel that shows. */
const menuName = (): string | null | undefined =>
  document.body.querySelector(".settings-menu")?.getAttribute("aria-label");
/** True when the panel `name` of the settings menu is hidden. */
const panelHidden = (name: string): HTMLElement["hidden"] | undefined | null =>
  document.body.querySelector<HTMLElement>(`[data-panel=${name}]`)?.hidden;

test("Left goes back to the row of the submenu; Up on the settings button opens the menu on its last row; a click out of the menu closes it", () => {
  const ui = open(fakeEdge(memory()), null);
  settingsButton().focus();
  press("ArrowUp");
  expect(focused()).toBe("info");
  press("ArrowUp");
  expect(focused()).toBe("advanced");
  // Right on Advanced: its submenu, on its first row; the rows that most viewers do not use are here.
  press("ArrowRight");
  expect(menuName()).toBe("Advanced");
  expect([panelHidden("main"), panelHidden("advanced")]).toEqual([true, false]);
  expect(focused()).toBe("words");
  press("End");
  expect(focused()).toBe("mode");
  press("ArrowRight");
  expect(menuName()).toBe("Appearance");
  press("ArrowLeft");
  expect(focused()).toBe("mode");
  press("Home");
  press("ArrowDown");
  expect(focused()).toBe("words");
  press("ArrowRight");
  expect(menuName()).toBe("Highlight spoken word");
  expect(focused()).toBe("words:off");
  // Left: back to Advanced, on the Highlight spoken word row; the caption rows follow it. Left again: back to
  // the main panel, on Advanced.
  press("ArrowLeft");
  expect(menuName()).toBe("Advanced");
  expect(focused()).toBe("words");
  press("ArrowDown");
  expect(focused()).toBe("colors");
  press("ArrowLeft");
  expect(menuName()).toBe("Settings");
  expect([panelHidden("main"), panelHidden("advanced")]).toEqual([false, true]);
  expect(focused()).toBe("advanced");
  press("ArrowUp");
  expect(focused()).toBe("speed");
  press("ArrowUp");
  expect(focused()).toBe("captions");
  press("ArrowRight");
  expect(focused()).toBe("show:on");
  press("ArrowLeft");
  expect(focused()).toBe("captions");
  expect(ui.state.menu).toEqual({ open: true, panel: "main" });
  // A click on the page, out of the player.
  document.body.click();
  expect(ui.state.menu).toEqual({ open: false });
  expect(settingsButton().getAttribute("aria-expanded")).toBe("false");
});

test("the Narrator row closes the menu and opens the dialog of the voices, whose current row is the voice of the setting", () => {
  const store = memory();
  store.setItem(SETTINGS.narrator.key, '{"narrator":"phonon/hugh"}');
  open(fakeEdge(store), null, MAEVE);
  settingsButton().click();
  menuItem("narrator").click();
  expect(settingsButton().getAttribute("aria-expanded")).toBe("false");
  expect(currentVoice()).toBe("Hugh (male)");
});

/** The voice of each row of the dialog of the voices ("" is "Use initial"). */
const rows = (): (string | null | undefined)[] =>
  [...document.body.querySelectorAll(".voices-list [data-voice]")].map((row) => row.getAttribute("data-voice"));

test("the dialog has only the prebuilt voices of the video, each in its group, after 'Use initial'", () => {
  open(fakeEdge(memory()), null, { initial: "phonon/zoey", prebuilt: ["phonon/zoey", "aula/george"] });
  settingsButton().click();
  menuItem("narrator").click();
  expect(rows()).toEqual(["", "aula/george", "phonon/zoey"]);
  expect(voiceRow("Use initial (Zoey)").getAttribute("data-voice")).toBe("");
});

test("a page whose browser speaks has no Narrator row", () => {
  open(fakeEdge(memory()), null);
  expect(rowShows()).toBe(false);
});

/** Whether the settings menu has the Narrator row: opens the menu and closes it. */
const rowShows = (): boolean => {
  settingsButton().click();
  expect(document.body.querySelector("[data-item=captions]")).not.toBeNull();
  const row = document.body.querySelector<HTMLElement>("[data-item=narrator]");
  settingsButton().click();
  return row != null && !row.hidden;
};

test("on a prebuilt page, a video with one prebuilt voice has no Narrator row and plays with that voice, not with the voice that the browser kept; with two prebuilt voices the row shows", () => {
  const zoey = "phonon/zoey";
  const mix = { thumbnail: { scene: { name: "a", bytes: 1 }, pictures: [] }, times: {} };
  const prebuilt = {
    mixFolder: "https://videos.example/aula-mix/",
    videos: {
      one: { narrator: zoey, prebuiltVoices: [zoey], mix },
      two: { narrator: zoey, prebuiltVoices: [zoey, "aula/george"], mix },
      three: { narrator: zoey, prebuiltVoices: [zoey, "aula/george"], mix },
    },
  };
  const store = memory();
  const fake = fakeEdge(store);
  const ui = open(fake, null);
  /** Opens `video`, as the app does. */
  const choose = (video: string): void => {
    offer(ui, store, offeredNarrators(prebuilt, video));
    ui.send({ type: "video", name: video, theme: THEME });
  };
  choose("two");
  expect(rowShows()).toBe(true);
  voiceRow("George (male)").click();
  expect(prebuiltVoice(ui.state)).toBe("aula/george");
  const kept = store.entries.get(SETTINGS.narrator.key);
  expect(kept).toContain("aula/george");
  choose("one");
  expect(rowShows()).toBe(false);
  expect(prebuiltVoice(ui.state)).toBe(zoey);
  // The page plays final sounds: it has no setting of the pauses and of the music.
  expect(rowShown(ui.state, "pauses")).toBe(false);
  expect(rowShown(ui.state, "mix")).toBe(false);
  expect(store.entries.get(SETTINGS.narrator.key)).toBe(kept);
  // The kept voice is the setting again on a video that offers it.
  choose("three");
  expect(rowShows()).toBe(true);
  expect(prebuiltVoice(ui.state)).toBe("aula/george");
});

test("the Info row of the settings menu and Info of the player's context menu open the Info dialog with the name of the voice; Close and Escape close it", () => {
  const ui = open(fakeEdge(memory()), null);
  settingsButton().click();
  expect(menuItem("info").textContent.trim()).toBe("Info");
  menuItem("info").click();
  const info = dialog();
  if (info == null) throw new Error("no Info dialog");
  expect(settingsButton().getAttribute("aria-expanded")).toBe("false");
  // The name of the voice, as the Narrator row shows it: no versions, commit or voice id (#2422).
  expect(info.querySelector(".playing-voice")?.textContent).toBe("voice George");
  expect(info.querySelector(".made-with")?.textContent).toBe("Made with aula.");
  expect(info.querySelectorAll("a")).toHaveLength(0);
  info.querySelector<HTMLElement>("[aria-label=Close]")?.click();
  expect(dialog()).toBeNull();
  // A right-click on the picture: the player's menu, with the focus on its one item.
  const right = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 20, clientY: 10 });
  document.body.querySelector(".stage")?.dispatchEvent(right);
  expect(right.defaultPrevented).toBe(true);
  const context = document.body.querySelector<HTMLElement>(".context-menu");
  expect(context?.hidden).toBe(false);
  expect(document.activeElement?.textContent).toBe("Info");
  // A click out of it closes it.
  // A click on the page, out of the player.
  document.body.click();
  expect(context?.hidden).toBe(true);
  document.body
    .querySelector(".stage")
    ?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  context?.querySelector("button")?.click();
  expect(context?.hidden).toBe(true);
  expect(dialog()?.querySelector(".made-with")).not.toBeNull();
  escape();
  expect(ui.state.info).toBe(false);
  expect(dialog()).toBeNull();
});

test("the mute button and the volume slider set the output level; the mute button shows the state, and the browser keeps them", () => {
  const store = memory();
  const fake = fakeEdge(store);
  open(fake, null);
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
  // The first level is the one of the start.
  expect(fake.levels).toEqual([1, 0.5, 0, 0.5, 0, 0.8]);
  // The next page has the same sound.
  mute.click();
  const next = fakeEdge(store);
  open(next, null);
  expect(next.levels).toEqual([0]);
  expect(document.body.querySelector(".mute")?.getAttribute("aria-pressed")).toBe("true");
  expect(document.body.querySelector<HTMLInputElement>(".volume")?.value).toBe("0.8");
});

test("the full screen button puts the player in full screen, and takes it out", () => {
  const fake = fakeEdge(memory());
  open(fake, null);
  document.body.querySelector<HTMLElement>(".fullscreen")?.click();
  open(fake, document.body);
  document.body.querySelector<HTMLElement>(".fullscreen")?.click();
  expect(fake.screen).toEqual(["request", "exit"]);
});

/** The player of the UI. */
const player = (): HTMLElement => document.body.querySelector<HTMLElement>(".player") ?? document.body;

/** A move of the mouse over the picture. */
const move = (): void => {
  document.body
    .querySelector(".stage")
    ?.dispatchEvent(new PointerEvent("pointermove", { pointerType: "mouse", bubbles: true }));
};

test("during play the controls hide 3 s after the last move of the mouse: one timer of the page, which runs again to the end of their time", () => {
  const fake = fakeEdge(memory());
  const ui = open(fake, null);
  ui.send({ type: "chosen" });
  ui.send({ type: "playing", playing: true });
  expect(player().getAttribute("data-controls")).toBe("hidden");
  move();
  expect(player().getAttribute("data-controls")).toBe("shown");
  fake.clock.now = 2000;
  move();
  // One timer for both moves.
  expect(fake.timers.map(({ ms }) => ms)).toEqual([AWAKE_MS]);
  fake.clock.now = AWAKE_MS;
  fake.timers[0]?.run();
  expect(player().getAttribute("data-controls")).toBe("shown");
  expect(fake.timers.map(({ ms }) => ms)).toEqual([AWAKE_MS, 2000]);
  fake.clock.now = 2000 + AWAKE_MS;
  fake.timers[1]?.run();
  expect(player().getAttribute("data-controls")).toBe("hidden");
});

test("the center buttons, a click on the picture and the shortcut keys reach the player", () => {
  const fake = fakeEdge(memory());
  const ui = open(fake, null);
  ui.send({ type: "chosen" });
  document.body.querySelector<HTMLElement>(".center-play")?.click();
  document.body.querySelector<HTMLElement>(".back10")?.click();
  document.body.querySelector<HTMLElement>(".forward10")?.click();
  document.body.querySelector<HTMLElement>(".stage")?.click();
  document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
  document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "k", bubbles: true, cancelable: true }));
  // The aula link is the link's own: a click or a key on it does not reach the player.
  const link = document.body.querySelector<HTMLElement>(".controls .aula-link");
  if (!link) throw new Error("no aula link");
  link.addEventListener("click", (event) => event.preventDefault());
  link.click();
  link.dispatchEvent(new KeyboardEvent("keydown", { key: "k", bubbles: true, cancelable: true }));
  expect(fake.player).toEqual(["toggle", "jump -10", "jump 10", "toggle", "jump 10", "toggle"]);
});

/** A click on the full screen button. */
const fullscreen = (): void => {
  document.body.querySelector<HTMLElement>(".fullscreen")?.click();
};

test("full screen on a phone held upright: the page asks for landscape, and a toast says to turn the device when the lock does not occur", async () => {
  const fake = fakeEdge(memory());
  open(fake, null);
  // No lock method (Safari): the toast, for 4 s.
  fullscreen();
  await settled();
  expect(fake.screen).toEqual(["request"]);
  expect(toast()).toBe(TURN_TEXT);
  expect(fake.timers.map(({ ms }) => ms)).toEqual([TURN_MS]);
  fake.timers[0]?.run();
  expect(toast()).toBe("");
  // A lock that occurs: no toast.
  const locks: string[] = [];
  fake.window.current = {
    innerWidth: 360,
    innerHeight: 740,
    screen: {
      orientation: {
        type: "portrait-primary",
        lock: (orientation) => {
          locks.push(orientation);
          return Promise.resolve();
        },
      },
    },
  };
  fullscreen();
  await settled();
  expect(locks).toEqual(["landscape"]);
  expect(toast()).toBe("");
  // Held wide: no lock is asked.
  fake.window.current = { ...fake.window.current, innerWidth: 740, innerHeight: 360 };
  fullscreen();
  await settled();
  expect(locks).toEqual(["landscape"]);
  expect(toast()).toBe("");
});

test("the Pauses row: 'Auto · <value>', a typed pause keeps the viewer's value and makes the video again; the reset removes its key", () => {
  const store = memory();
  const fake = fakeEdge(store);
  const ui = open(fake, null);
  ui.send({
    type: "video",
    name: "slow",
    theme: { ...THEME, pauses: { paragraphPauseSeconds: 3, sentencePauseSeconds: 0.5 } },
  });
  const row = menuItem("pauses");
  expect(row.querySelector(".value")?.textContent).toBe("Auto · 3 s · 0.5 s");
  expect(row.getAttribute("data-choice")).toBe("video");
  settingsButton().click();
  menuItem("advanced").click();
  row.click();
  expect(focused()).toBe("pause:paragraph");
  const field = menuItem("pause:sentence");
  if (!(field instanceof HTMLInputElement)) throw new Error("the sentence pause is not an input");
  expect(field.value).toBe("0.5");
  expect(menuItem("reset:pauses").textContent).toBe("Auto: the video's value (3 s · 0.5 s)");
  typeIn(field, "0.25");
  leave(field);
  expect(row.querySelector(".value")?.textContent).toBe("3 s · 0.25 s");
  expect(row.getAttribute("data-choice")).toBe("viewer");
  expect(store.getItem(SETTINGS.pauses.key)).toBe('{"paragraphPauseSeconds":3,"sentencePauseSeconds":0.25}');
  expect(fake.calls.at(-1)).toBe(
    `tune ${JSON.stringify({ pauses: { paragraphPauseSeconds: 3, sentencePauseSeconds: 0.25 }, mix: CATALOG.mix })}`,
  );
  // A pause under 0 changes nothing: the field shows the pause again when it loses the focus.
  typeIn(field, "-1");
  leave(field);
  expect(store.getItem(SETTINGS.pauses.key)).toBe('{"paragraphPauseSeconds":3,"sentencePauseSeconds":0.25}');
  menuItem("reset:pauses").click();
  expect(field.value).toBe("0.5");
  expect(row.querySelector(".value")?.textContent).toBe("Auto · 3 s · 0.5 s");
  expect(store.getItem(SETTINGS.pauses.key)).toBeNull();
  expect(fake.calls.at(-1)).toBe(`tune ${JSON.stringify({ pauses: null, mix: CATALOG.mix })}`);
});

test("a number field keeps the typed text until the viewer leaves it or presses Enter; a step applies at once", () => {
  const store = memory();
  const fake = fakeEdge(store);
  open(fake, null);
  settingsButton().click();
  menuItem("advanced").click();
  menuItem("pauses").click();
  const field = menuItem("pause:sentence");
  if (!(field instanceof HTMLInputElement)) throw new Error("the sentence pause is not an input");
  expect(field.value).toBe("1");
  // Typed text shows, and changes nothing yet.
  typeIn(field, "0.2");
  expect(field.value).toBe("0.2");
  expect(store.getItem(SETTINGS.pauses.key)).toBeNull();
  // Enter applies it.
  flushSync(() => {
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  });
  expect(JSON.parse(store.getItem(SETTINGS.pauses.key) ?? "null")).toMatchObject({ sentencePauseSeconds: 0.2 });
  expect(field.value).toBe("0.2");
  // A step (an `input` event with no `inputType`) applies at once, with no blur.
  putIn(field, "0.3", false);
  expect(JSON.parse(store.getItem(SETTINGS.pauses.key) ?? "null")).toMatchObject({ sentencePauseSeconds: 0.3 });
  expect(field.value).toBe("0.3");
  // Text that is not a number shows while typed, and leaving the field shows the number again.
  typeIn(field, "");
  expect(field.value).toBe("");
  leave(field);
  expect(field.value).toBe("0.3");
  expect(JSON.parse(store.getItem(SETTINGS.pauses.key) ?? "null")).toMatchObject({ sentencePauseSeconds: 0.3 });
});

test("the Music row: a typed duck keeps the viewer's mix, and a new page reads it; the reset removes its key", () => {
  const store = memory();
  const fake = fakeEdge(store);
  open(fake, null);
  const row = menuItem("mix");
  expect(row.querySelector(".value")?.textContent).toBe("Auto · 28 LU under the voice");
  settingsButton().click();
  menuItem("advanced").click();
  row.click();
  const level = menuItem("mix:level");
  const bass = menuItem("mix:bass");
  if (!(level instanceof HTMLInputElement) || !(bass instanceof HTMLInputElement)) throw new Error("no input");
  expect([level.value, bass.value]).toEqual(["28", "-6"]);
  typeIn(bass, "-9");
  leave(bass);
  const mix = { ...CATALOG.mix, ducksDb: { ...CATALOG.mix.ducksDb, bass: -9 } };
  expect(fake.calls.at(-1)).toBe(`tune ${JSON.stringify({ pauses: null, mix })}`);
  expect(row.getAttribute("data-choice")).toBe("viewer");
  const again = open(fakeEdge(store), null);
  expect(setting(again.state, "mix")).toEqual(mix);
  settingsButton().click();
  menuItem("advanced").click();
  menuItem("mix").click();
  expect(menuItem("mix:bass")).toHaveProperty("value", "-9");
  menuItem("reset:mix").click();
  expect(store.getItem(SETTINGS.mix.key)).toBeNull();
  expect(menuItem("mix").querySelector(".value")?.textContent).toBe("Auto · 28 LU under the voice");
});
