import { type Voice, voices as allVoices } from "@beff/aula-core";
import type { VoiceChoice } from "@beff/aula-project";
import { beforeEach, expect, test } from "vitest";

import { MARKUP } from "../markup.ts";
import { readSetting, SETTINGS, type SettingStore } from "../settings.ts";
import { Page } from "../view.ts";
import type { UiEdge } from "./edge.ts";
import { listen, uiDom } from "./render.ts";
import { start } from "./state.ts";
import { createUi, TOAST_MS, type Ui } from "./ui.ts";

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

/** A download of the files of a voice that the test ends: `done` or `fail`. */
interface Download {
  voice: Voice;
  signal: AbortSignal;
  done(): void;
  fail(message: string): void;
}

/** A plain edge on the store `settings`: it records what the app gets, and keeps the downloads and
 * the timers for the test to end. */
const fakeEdge = (settings: SettingStore) => {
  const calls: string[] = [];
  const downloads: Download[] = [];
  const timers: { ms: number; run: () => void }[] = [];
  const edge: UiEdge = {
    settings,
    focus: (element) => {
      element.focus();
    },
    after: (ms, then) => {
      timers.push({ ms, run: then });
    },
    prepare: (voice, signal) => {
      calls.push(`prepare ${voice}`);
      const { promise, resolve, reject } = Promise.withResolvers<void>();
      downloads.push({ voice, signal, done: () => resolve(), fail: (message) => reject(new Error(message)) });
      return promise;
    },
    cancelLoad: () => {
      calls.push("cancel load");
    },
    expect: (voice) => {
      calls.push(`expect ${String(voice)}`);
    },
    useVoice: (choice: VoiceChoice) => {
      calls.push(`use ${String(choice.picked)}`);
    },
  };
  return { edge, calls, downloads, timers };
};

beforeEach(() => {
  document.body.innerHTML = MARKUP;
});

/** A UI on a new page with `edge`, as the app makes it: it reads the kept settings one time, with
 * the voices `runnable` (an isolated page runs each one). */
const open = (edge: UiEdge, runnable: readonly Voice[] = allVoices): Ui => {
  document.body.innerHTML = MARKUP;
  const dom = uiDom(document.body);
  const ui = createUi(dom, edge, start());
  listen(dom, (event) => {
    ui.send(event);
  });
  ui.send({
    type: "kept",
    captions: readSetting(edge.settings, SETTINGS.captions),
    narrator: readSetting(edge.settings, SETTINGS.narrator),
    runnable,
  });
  return ui;
};

const button = (): HTMLElement => document.body.querySelector<HTMLElement>(".controls .captions") ?? document.body;
const menuItem = (id: string): HTMLElement =>
  document.body.querySelector<HTMLElement>(`[data-item="${id}"]`) ?? document.body;
const rowValue = (): string | null | undefined =>
  document.body.querySelector("[data-open=captions] .value")?.textContent;
/** The row of the dialog of the voices whose name is `name`. */
const voiceRow = (name: string): HTMLElement =>
  document.body.querySelector<HTMLElement>(`.voices-list [aria-label="${name}"]`) ?? document.body;
/** The name of the current row of the dialog. */
const currentVoice = (): string | null | undefined =>
  document.body.querySelector(".voices-list [aria-current=true]")?.getAttribute("aria-label");
const toast = (): string | null | undefined => document.body.querySelector(".voice-toast")?.textContent;
const banner = (): HTMLElement => document.body.querySelector<HTMLElement>(".recommend") ?? document.body;
/** The result of a download that the test ended goes to the UI: through `attempt` and its `then`, a
 * few microtasks. */
const settled = async (): Promise<void> => {
  for (let hop = 0; hop < 10; hop += 1) await Promise.resolve();
};

test("a click on the captions button keeps the setting; a click back to the default removes its key", () => {
  const store = memory();
  const ui = open(fakeEdge(store).edge);
  button().click();
  expect(ui.state.captions).toEqual({ on: false, size: "medium" });
  expect(button().getAttribute("aria-pressed")).toBe("false");
  expect(store.entries.get(SETTINGS.captions.key)).toBe('{"on":false,"size":"medium"}');
  button().click();
  expect(store.entries.has(SETTINGS.captions.key)).toBe(false);
});

test("a new page on the same store shows the kept captions: off, and their size", () => {
  const store = memory();
  open(fakeEdge(store).edge);
  menuItem("size:large").click();
  button().click();
  const ui = open(fakeEdge(store).edge);
  expect(ui.state.captions).toEqual({ on: false, size: "large" });
  expect(button().getAttribute("aria-pressed")).toBe("false");
  expect(rowValue()).toBe("Off");
  button().click();
  expect(rowValue()).toBe("On · Large");
  expect(document.body.querySelector(".stage .caption")?.getAttribute("data-size")).toBe("large");
});

test("a pick keeps the voice; a new page on the same store builds with it, and shows it with the captions", () => {
  const store = memory();
  const { edge, calls } = fakeEdge(store);
  open(edge);
  voiceRow("aula-voice (female)").click();
  menuItem("size:small").click();
  expect(JSON.parse(store.entries.get(SETTINGS.narrator.key) ?? "null")).toEqual({
    _tag: "picked",
    narrator: "aula-voice",
  });
  // aula-voice downloads nothing.
  expect(calls).toEqual(["expect aula-voice", "use aula-voice"]);
  const again = fakeEdge(store);
  const ui = open(again.edge);
  // The first build of the new page uses the kept voice: the app gives it `ui.state.voices`.
  expect(ui.state.voices).toEqual({ picked: "aula-voice", runnable: allVoices });
  expect(again.calls).toEqual([]);
  expect(currentVoice()).toBe("aula-voice (female)");
  expect(document.body.querySelector("[data-open=narrator] .value")?.textContent).toBe("aula-voice");
  expect(rowValue()).toBe("On · Small");
  // Back to the defaults: each key goes.
  voiceRow("Use recommended (aula-voice)").click();
  menuItem("size:medium").click();
  expect(store.entries.size).toBe(0);
});

test("a pick whose download fails keeps the voice that played, and a toast says what failed until its time ends", async () => {
  const store = memory();
  store.setItem(SETTINGS.narrator.key, '{"_tag":"picked","narrator":"aula-voice"}');
  const { edge, calls, downloads, timers } = fakeEdge(store);
  open(edge);
  voiceRow("Hugh (male)").click();
  expect(calls).toEqual(["expect phonon/hugh", "prepare phonon/hugh"]);
  downloads[0]?.fail("abc/voice.bin: HTTP 404");
  await settled();
  expect(toast()).toBe("The voice Hugh did not load: abc/voice.bin: HTTP 404");
  expect(currentVoice()).toBe("aula-voice (female)");
  expect(calls.slice(2)).toEqual(["cancel load", "expect null"]);
  expect(store.entries.get(SETTINGS.narrator.key)).toBe('{"_tag":"picked","narrator":"aula-voice"}');
  expect(timers.map(({ ms }) => ms)).toEqual([TOAST_MS]);
  timers[0]?.run();
  expect(toast()).toBe("");
});

test("a newer pick stops the download of the one before, and the end of the old download changes nothing", async () => {
  const store = memory();
  const { edge, calls, downloads } = fakeEdge(store);
  const ui = open(edge);
  voiceRow("Hugh (male)").click();
  voiceRow("Maeve (female)").click();
  expect(downloads[0]?.signal.aborted).toBe(true);
  expect(downloads[1]?.signal.aborted).toBe(false);
  downloads[0]?.fail("cancelled");
  await settled();
  expect(toast()).toBe("");
  downloads[1]?.done();
  await settled();
  expect(ui.state.voices.picked).toBe("phonon/maeve");
  expect(currentVoice()).toBe("Maeve (female)");
  expect(calls).toEqual([
    "expect phonon/hugh",
    "prepare phonon/hugh",
    "cancel load",
    "expect phonon/maeve",
    "prepare phonon/maeve",
    "use phonon/maeve",
  ]);
});

test("'Cancel' of a pick stops its download; its later end changes nothing", async () => {
  const store = memory();
  const { edge, calls, downloads } = fakeEdge(store);
  const ui = open(edge);
  voiceRow("Hugh (male)").click();
  document.body.querySelector<HTMLElement>(".voice-cancel")?.click();
  expect(downloads[0]?.signal.aborted).toBe(true);
  downloads[0]?.done();
  await settled();
  expect(ui.state.voices.picked).toBeNull();
  expect(store.entries.size).toBe(0);
  expect(calls).toEqual(["expect phonon/hugh", "prepare phonon/hugh", "cancel load", "expect null"]);
});

test("a kept voice that the page cannot run: a toast says so, its key goes, and the menu has no Narrator row", () => {
  const store = memory();
  store.setItem(SETTINGS.narrator.key, '{"_tag":"picked","narrator":"phonon/hugh"}');
  const ui = open(fakeEdge(store).edge, ["aula-voice"]);
  expect(toast()).toBe("The voice Hugh is not available here. The video uses its recommended voice.");
  expect(store.entries.has(SETTINGS.narrator.key)).toBe(false);
  expect(ui.state.voices.picked).toBeNull();
  expect(document.body.querySelector<HTMLElement>("[data-open=narrator]")?.hidden).toBe(true);
});

test("a kept aula-voice on a page that runs only aula-voice: no toast, no banner, and the key stays", () => {
  const store = memory();
  store.setItem(SETTINGS.narrator.key, '{"_tag":"picked","narrator":"aula-voice"}');
  const ui = open(fakeEdge(store).edge, ["aula-voice"]);
  ui.send({ type: "video", name: "voice-phonon", recommended: "phonon/maeve" });
  expect(toast()).toBe("");
  expect(document.body.querySelector<HTMLElement>(".recommend")?.hidden).toBe(true);
  expect(store.entries.get(SETTINGS.narrator.key)).toBe('{"_tag":"picked","narrator":"aula-voice"}');
});

test("kept values that do not parse here: each setting is its default, with no toast, and the keys stay", () => {
  const store = memory();
  const values = ['{"_tag":"mixed","voices":["hugh"]}', '{"_tag":"picked","narrator":"phonon/nobody"}'];
  for (const value of values) {
    store.setItem(SETTINGS.narrator.key, value);
    store.setItem(SETTINGS.captions.key, '{"on":false,"size":"huge"}');
    const ui = open(fakeEdge(store).edge);
    ui.send({ type: "video", name: "voice-phonon", recommended: "phonon/maeve" });
    expect(ui.state.voices.picked).toBeNull();
    expect(ui.state.captions).toEqual({ on: true, size: "medium" });
    expect(toast()).toBe("");
    expect(currentVoice()).toBe("Use recommended (Maeve)");
    expect(document.body.querySelector<HTMLElement>(".recommend")?.hidden).toBe(true);
    expect(store.entries.get(SETTINGS.narrator.key)).toBe(value);
    expect(store.entries.get(SETTINGS.captions.key)).toBe('{"on":false,"size":"huge"}');
  }
});

test("the banner: 'Keep' hides it and keeps the setting; a new page shows it again; 'Use' sets 'Use recommended'", async () => {
  const store = memory();
  store.setItem(SETTINGS.narrator.key, '{"_tag":"picked","narrator":"aula-voice"}');
  const ui = open(fakeEdge(store).edge);
  ui.send({ type: "video", name: "voice-phonon", recommended: "phonon/maeve" });
  expect(banner().hidden).toBe(false);
  banner().querySelector<HTMLElement>(".recommend-keep")?.click();
  expect(banner().hidden).toBe(true);
  expect(store.entries.get(SETTINGS.narrator.key)).toBe('{"_tag":"picked","narrator":"aula-voice"}');
  const { edge, calls, downloads } = fakeEdge(store);
  const again = open(edge);
  again.send({ type: "video", name: "start-here", recommended: "phonon/maeve" });
  expect(banner().hidden).toBe(false);
  banner().querySelector<HTMLElement>(".recommend-use")?.click();
  expect(banner().hidden).toBe(true);
  downloads[0]?.done();
  await settled();
  expect(store.entries.has(SETTINGS.narrator.key)).toBe(false);
  expect(calls).toEqual(["expect phonon/maeve", "prepare phonon/maeve", "use null"]);
});

/** The fake edge of a `Page` on the store `settings`. */
const pageOn = (settings: SettingStore): Page => new Page(document, fakeEdge(settings).edge);

test("the keys: the menu opens on the Narrator row; it opens the dialog on the voice of the setting; Escape gives the focus back", () => {
  const store = memory();
  const page = pageOn(store);
  page.send({
    type: "kept",
    captions: readSetting(store, SETTINGS.captions),
    narrator: readSetting(store, SETTINGS.narrator),
    runnable: allVoices,
  });
  page.send({ type: "video", name: "voice-phonon", recommended: "phonon/maeve" });
  // Enter on the settings button is a click on it.
  page.settings.click();
  const row = document.body.querySelector<HTMLElement>("[data-open=narrator]");
  expect(document.activeElement).toBe(row);
  expect(row?.getAttribute("aria-label")).toBe("Narrator: Auto · Maeve");
  row?.click();
  const dialog = document.body.querySelector("dialog");
  expect(dialog?.open).toBe(true);
  expect(page.settings.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Use recommended (Maeve)");
  // Escape: the browser closes the dialog.
  dialog?.close();
  expect(page.uiState.dialog).toBe(false);
  expect(document.activeElement).toBe(page.settings);
  // A pick closes the dialog, and gives the focus back to the settings button.
  row?.click();
  voiceRow("aula-voice (female)").click();
  expect(dialog?.open).toBe(false);
  expect(document.activeElement).toBe(page.settings);
});

test("the page hides the caption line while the captions are off, and shows the text of the frame when they are on", () => {
  const store = memory();
  const page = pageOn(store);
  page.send({
    type: "kept",
    captions: readSetting(store, SETTINGS.captions),
    narrator: readSetting(store, SETTINGS.narrator),
    runnable: allVoices,
  });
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

test("the indicator names the load of a voice, with its share, and 'Cancel' shows only while a voice loads", () => {
  const page = pageOn(memory());
  const moment = {
    now: 0,
    duration: 10,
    playback: "starting",
    caption: null,
    waiting: true,
    loading: true,
    error: null,
    chapter: 0,
    ready: [],
    readyEnd: 0,
    making: null,
  } as const;
  const busy = document.body.querySelector(".waits .busy");
  const cancel = document.body.querySelector<HTMLElement>(".voice-cancel");
  page.render({ ...moment, wait: { kind: "voice", voice: "phonon/maeve", received: 50, total: 200 } });
  expect(busy?.textContent).toBe("Loading the voice Maeve… 25%");
  expect(cancel?.hidden).toBe(false);
  page.render({ ...moment, wait: { kind: "start", voice: "phonon/maeve" } });
  expect(busy?.textContent).toBe("Starting the voice Maeve…");
  expect(cancel?.hidden).toBe(false);
  page.render({ ...moment, wait: { kind: "build" } });
  expect(busy?.textContent).toBe("Building the video…");
  expect(cancel?.hidden).toBe(true);
});
