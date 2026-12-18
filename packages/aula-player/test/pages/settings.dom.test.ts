import { pageVoices } from "../fixtures/catalog.ts";
import type { VoiceChoice } from "aula-voice";
import { afterEach, expect, test } from "vitest";

import { openPage, shown, type TestPage } from "../fixtures/page.ts";
import { MENU_ROWS, readSettings, SETTINGS, type SettingStore, type Speed, VIDEO, viewer } from "../../src/settings.ts";
import type { Outside } from "../../src/ui/edge.ts";
import { isItem, ITEMS, type Panel, setting } from "../../src/ui/state.ts";

// The settings menu, the dialog of the voices and the Info dialog (src/pages/settings.tsx) in
// happy-dom: their roles, accessible names, checked and current states, and their keyboard
// interaction (open and close, arrows, submenu back, a pick, Escape, focus return), on the
// whole page (the player island and React in its portal in the player box). The rules of the
// state are in src/ui/state.test.ts; the kept settings across pages, with the same assertions on
// the rows, are in src/ui/ui.dom.test.ts.

let current: TestPage | null | undefined = null;
afterEach(() => {
  current?.root.unmount();
  current = null;
});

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

/** What the app gives the page, as plain fakes on the store `settings`: the calls of the voice
 * and the speed are recorded, and a download of a voice is one the test ends. */
const fakeOutside = (settings: SettingStore) => {
  const calls: string[] = [];
  const downloads: { voice: string; done(): void }[] = [];
  const outside: Outside = {
    settings,
    prepare: (voice) => {
      calls.push(`prepare ${voice}`);
      const { promise, resolve } = Promise.withResolvers<void>();
      downloads.push({ voice, done: () => resolve() });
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
    crash: (message) => {
      calls.push(`crash ${message}`);
    },
    useSpeed: (speed: Speed) => {
      calls.push(`speed ${String(speed)}`);
    },
    useTuning: () => undefined,
  };
  return { outside, calls, downloads };
};
type Fake = ReturnType<typeof fakeOutside>;

/** The page at intro of an English site, with the kept settings of `store`, and its fake outside.
 * `voices` are the voices of its site (`PageData.voices`). */
async function settingsPage(
  store: SettingStore & { entries: Map<string, string> },
  voices: readonly string[],
): Promise<{ page: TestPage["page"]; fake: Fake; store: SettingStore & { entries: Map<string, string> } }> {
  const fake = fakeOutside(store);
  current = await openPage("intro/", {}, fake.outside, [], "en", undefined, voices);
  const page = current.page;
  shown(() => {
    page.send({ type: "kept", settings: readSettings(store, voices) });
  });
  return { page, fake, store };
}

/** The theme of a video that recommends Maeve, with the default captions. */
const maeveTheme = {
  narrator: "phonon/maeve",
  captions: { on: true, size: "medium", colors: "white-on-dark" },
  pauses: { paragraphPauseSeconds: 2, sentencePauseSeconds: 1 },
  mode: "viewer",
  page: { accent: { light: "#0B57D0", dark: "#8AB4F8" }, article: true, slides: true },
  background: "#0F1318",
} as const;

/** Shows the video that recommends Maeve on `page`. */
const onMaeve = (page: TestPage["page"]): void => {
  shown(() => {
    page.send({ type: "video", name: "voice-phonon", theme: maeveTheme });
  });
};

/** The item `id` of the menu; a missing one fails the test. */
const item = (id: string): HTMLElement => {
  const found = document.querySelector<HTMLElement>(`[data-item="${id}"]`);
  if (found == null) throw new Error(`the menu has no [data-item="${id}"]`);
  return found;
};

/** The panel `panel` of the menu. */
const panel = (id: Panel): HTMLElement => {
  const found = document.querySelector<HTMLElement>(`[data-panel=${id}]`);
  if (found == null) throw new Error(`the menu has no panel ${id}`);
  return found;
};

/** The menu element. */
const menu = (): HTMLElement => {
  const found = document.querySelector<HTMLElement>(".settings-menu");
  if (found == null) throw new Error("the page has no settings menu");
  return found;
};

/** The settings button of the bar. */
const settingsButton = (): HTMLElement => {
  const found = document.querySelector<HTMLElement>(".settings-button");
  if (found == null) throw new Error("the page has no settings button");
  return found;
};

/** The ids of the checked items of the menu. */
const checked = (): string[] =>
  ITEMS.filter((id) => document.querySelector(`[data-item="${id}"]`)?.getAttribute("aria-checked") === "true");

/** Clicks `element`, with the new state shown at once. */
const click = (element: HTMLElement): void => {
  shown(() => {
    element.click();
  });
};

/** Sends the key `key` to `target`; true when the default action of the key was stopped. */
const press = (target: HTMLElement, key: string): boolean => {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  shown(() => {
    target.dispatchEvent(event);
  });
  return event.defaultPrevented;
};

/** The dialogs of the page, by their class. */
const dialog = (name: "voices" | "info"): HTMLDialogElement => {
  const found = document.querySelector<HTMLDialogElement>(`dialog.${name}`);
  if (found == null) throw new Error(`the page has no dialog ${name}`);
  return found;
};

/** The rows of the dialog of the voices. */
const voiceRows = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(".voices-list button")];

/** The row of the dialog whose name is `name`. */
const voiceRow = (name: string): HTMLElement => {
  const found = voiceRows().find((button) => button.getAttribute("aria-label") === name);
  if (!found) throw new Error(`the dialog has no row ${name}`);
  return found;
};

/** The names of the rows with `aria-current`. */
const currentVoices = (): (string | null | undefined)[] =>
  voiceRows()
    .filter((button) => button.getAttribute("aria-current") === "true")
    .map((button) => button.getAttribute("aria-label"));

/** The heading of the section `section` of the dialog. */
const heading = (section: Element | undefined | null): string | null | undefined =>
  section && document.getElementById(section.getAttribute("aria-labelledby") ?? "")?.textContent;

/** A download of a pick that the test ends goes to the UI through its promise, a few microtasks. */
const settled = async (): Promise<void> => {
  for (let hop = 0; hop < 10; hop += 1) await Promise.resolve();
};

test("the menu and its dialogs are in the player box (their portal), and each row of the table has one row in its panel, with its label", async () => {
  const { page } = await settingsPage(memory(), pageVoices("en"));
  expect(menu().closest(".player")).toBe(page.box);
  expect(dialog("voices").closest(".player")).toBe(page.box);
  expect(dialog("info").closest(".player")).toBe(page.box);
  for (const [id, { label, panel: panelId }] of Object.entries(MENU_ROWS)) {
    expect(isItem(id)).toBe(true);
    const element = item(id);
    expect(element.querySelector(".name")?.textContent).toBe(label);
    expect(element.closest("[data-panel]")?.getAttribute("data-panel")).toBe(panelId);
    expect(element.getAttribute("role")).toBe("menuitem");
    expect(element.getAttribute("tabindex")).toBe("-1");
  }
});

test("the captions off, small: 'Off' and 'Small' are checked, and the row says 'Off'; on, large: checked, and 'On · Large'", async () => {
  const { page } = await settingsPage(memory(), pageVoices("en"));
  shown(() => {
    page.send({
      type: "kept",
      settings: { ...page.ui.state.settings, captions: viewer({ on: false, size: "small" }) },
    });
  });
  expect(checked()).toEqual(["show:off", "size:small", "colors:white-on-dark", "words:off", "speed:1", "mode:light"]);
  expect(item("captions").querySelector(".value")?.textContent).toBe("Off");
  expect(item("captions").getAttribute("aria-label")).toBe("Captions: Off");
  expect(item("captions").getAttribute("title")).toBe("Captions: Off");
  shown(() => {
    page.send({
      type: "kept",
      settings: { ...page.ui.state.settings, captions: viewer({ on: true, size: "large" }) },
    });
  });
  expect(checked()).toEqual(["show:on", "size:large", "colors:white-on-dark", "words:off", "speed:1", "mode:light"]);
  expect(item("captions").querySelector(".value")?.textContent).toBe("On · Large");
  expect(item("captions").getAttribute("aria-label")).toBe("Captions: On · Large");
});

test("the speed 1.5: its item is checked, and the Speed row says '1.5×'", async () => {
  const { page } = await settingsPage(memory(), pageVoices("en"));
  shown(() => {
    page.send({
      type: "kept",
      settings: { ...page.ui.state.settings, speed: viewer(1.5) },
    });
  });
  expect(checked()).toContain("speed:1.5");
  expect(item("speed").querySelector(".value")?.textContent).toBe("1.5×");
  expect(item("speed").getAttribute("aria-label")).toBe("Speed: 1.5×");
});

test("each row shows 'Auto · <value>' for the video's value, and the viewer's value alone with a mark; each submenu has 'Auto: the video's value'", async () => {
  const { page } = await settingsPage(memory(), pageVoices("en"));
  onMaeve(page);
  shown(() => {
    page.send({
      type: "video",
      name: "quiet",
      theme: { ...maeveTheme, captions: { on: false, size: "large", colors: "white-on-dark" } },
    });
  });
  const shownRow = (id: "narrator" | "captions" | "speed") => ({
    value: item(id).querySelector(".value")?.textContent,
    label: item(id).getAttribute("aria-label"),
    choice: item(id).getAttribute("data-choice"),
  });
  expect(shownRow("narrator")).toEqual({ value: "Auto · Maeve", label: "Narrator: Auto · Maeve", choice: "video" });
  expect(shownRow("captions")).toEqual({ value: "Auto · Off", label: "Captions: Auto · Off", choice: "video" });
  expect(shownRow("speed")).toEqual({ value: "Auto · 1×", label: "Speed: Auto · 1×", choice: "video" });
  expect(item("reset:captions").textContent).toBe("Auto: the video's value (Off)");
  expect(item("reset:speed").textContent).toBe("Auto: the video's value (1×)");
  // The viewer's values: the value alone, with the mark.
  shown(() => {
    page.send({
      type: "kept",
      settings: {
        ...page.ui.state.settings,
        narrator: viewer("phonon/hugh"),
        captions: viewer({ on: true, size: "small" }),
        speed: viewer(1),
      },
    });
  });
  expect(shownRow("narrator")).toEqual({ value: "Hugh", label: "Narrator: Hugh", choice: "viewer" });
  expect(shownRow("captions")).toEqual({ value: "On · Small", label: "Captions: On · Small", choice: "viewer" });
  expect(shownRow("speed")).toEqual({ value: "1×", label: "Speed: 1×", choice: "viewer" });
  // The reset still names the video's value.
  expect(item("reset:captions").textContent).toBe("Auto: the video's value (Off)");
});

test("the menu closed, open on its main panel, open on the Captions submenu, closed again", async () => {
  const { page } = await settingsPage(memory(), pageVoices("en"));
  const shows = () => ({
    expanded: settingsButton().getAttribute("aria-expanded"),
    label: menu().getAttribute("aria-label"),
    main: !panel("main").hidden,
    captions: !panel("captions").hidden,
    open: menu().getAttribute("data-open"),
  });
  expect(shows()).toEqual({ expanded: "false", label: "Settings", main: true, captions: false, open: null });
  click(settingsButton());
  expect(shows()).toEqual({ expanded: "true", label: "Settings", main: true, captions: false, open: "true" });
  click(item("captions"));
  expect(shows()).toEqual({ expanded: "true", label: "Captions", main: false, captions: true, open: "true" });
  expect(document.activeElement).toBe(item("show:on"));
  // Back: to the main panel, on the Captions row.
  click(item("back:captions"));
  expect(shows()).toEqual({ expanded: "true", label: "Settings", main: true, captions: false, open: "true" });
  expect(document.activeElement).toBe(item("captions"));
  // A click out of the menu and its button closes it; the next open shows the main panel.
  shown(() => {
    document.body.click();
  });
  expect(page.ui.state.menu).toEqual({ open: false });
  expect(shows()).toEqual({ expanded: "false", label: "Settings", main: true, captions: false, open: null });
});

test("each row that opens a submenu is described by the note at the top of its submenu (#1266); the Narrator row has none", async () => {
  await settingsPage(memory(), pageVoices("en"));
  const submenus = ["captions", "speed", "advanced", "words", "colors", "pauses", "mix", "mode"] as const;
  // The list is each row of the table with a note.
  expect(submenus).toHaveLength(Object.values(MENU_ROWS).filter((entry) => "note" in entry).length);
  expect(item("narrator").getAttribute("aria-describedby")).toBeNull();
  for (const id of submenus) {
    const element = item(id);
    expect(element.getAttribute("data-open")).toBe(id);
    expect(element.getAttribute("aria-describedby")).toBe(`settings-note-${id}`);
    const noted = document.getElementById(`settings-note-${id}`);
    if (noted == null) throw new Error(`the page has no #settings-note-${id}`);
    expect(noted.textContent).toBe(MENU_ROWS[id].note);
    expect(noted.textContent?.trim()).not.toBe("");
    expect(noted.getAttribute("aria-hidden")).toBe("true");
    expect(noted.hasAttribute("data-item")).toBe(false);
    expect(noted.closest("[data-panel]")?.getAttribute("data-panel")).toBe(id);
    // The note is under the Back row of its panel.
    expect(item(`back:${id}`).compareDocumentPosition(noted) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  }
});

test("the open menu is described by the note of the panel that shows (#1266); the main panel has none", async () => {
  const { page } = await settingsPage(memory(), pageVoices("en"));
  const showing = (panelId: Panel): string | null | undefined => {
    shown(() => {
      if (page.ui.state.menu.open) page.send({ type: "settings click" });
      page.send({ type: "settings click" });
      if (panelId !== "main") page.send({ type: "menu click", item: panelId });
    });
    return menu().getAttribute("aria-describedby");
  };
  expect(showing("main")).toBeNull();
  for (const panelId of ["advanced", "captions", "colors", "words", "speed", "pauses", "mix", "mode"] as const)
    expect(showing(panelId)).toBe(`settings-note-${panelId}`);
  shown(() => {
    page.send({ type: "settings click" });
  });
  expect(page.ui.state.menu).toEqual({ open: false });
  expect(menu().getAttribute("aria-describedby")).toBeNull();
});

test("the 'Highlight spoken word' row opens the submenu with that name (#1266)", async () => {
  const { page } = await settingsPage(memory(), pageVoices("en"));
  click(settingsButton());
  click(item("advanced"));
  click(item("words"));
  expect(page.ui.state.menu).toEqual({ open: true, panel: "words" });
  expect(item("words").querySelector(".name")?.textContent).toBe("Highlight spoken word");
  expect(item("words").getAttribute("aria-label")).toBe("Highlight spoken word: Auto · Off");
  expect(item("words").getAttribute("aria-describedby")).toBe("settings-note-words");
  expect(menu().getAttribute("aria-label")).toBe("Highlight spoken word");
  expect(item("back:words").getAttribute("aria-label")).toBe("Back: Highlight spoken word");
  expect(panel("words").hidden).toBe(false);
  expect(panel("words").querySelector("[role=group]")?.getAttribute("aria-label")).toBe("Highlight spoken word");
});

test("the Narrator row always shows; the radio items only have aria-checked", async () => {
  const { page } = await settingsPage(memory(), pageVoices("en"));
  expect(item("narrator").hidden).toBe(false);
  shown(() => {
    page.send({ type: "kept", settings: page.ui.state.settings });
  });
  expect(item("narrator").hidden).toBe(false);
  for (const id of ["narrator", "captions", "back:captions"] as const)
    expect(item(id).hasAttribute("aria-checked")).toBe(false);
});

test("a key in the menu is an event with the item that has the focus; Tab keeps its default action; other keys are none", async () => {
  const { page } = await settingsPage(memory(), pageVoices("en"));
  click(settingsButton());
  click(item("captions"));
  shown(() => {
    item("show:on").focus();
  });
  expect(press(item("show:on"), "ArrowUp")).toBe(true);
  // ArrowUp moved the focus to the item before it in the submenu.
  expect(document.activeElement).toBe(item("show:off"));
  shown(() => {
    item("show:on").focus();
  });
  expect(press(item("show:on"), "Escape")).toBe(true);
  expect(page.ui.state.menu).toEqual({ open: false });
  expect(document.activeElement).toBe(settingsButton());
  click(settingsButton());
  click(item("captions"));
  shown(() => {
    item("show:on").focus();
  });
  expect(press(item("show:on"), "Tab")).toBe(false);
  expect(page.ui.state.menu).toEqual({ open: false });
  click(settingsButton());
  click(item("captions"));
  shown(() => {
    item("show:on").focus();
  });
  expect(press(item("show:on"), "a")).toBe(false);
  expect(press(item("show:on"), "Enter")).toBe(false);
  // No item has the focus.
  shown(() => {
    settingsButton().focus();
  });
  expect(press(menu(), "End")).toBe(true);
  expect(document.activeElement).not.toBe(settingsButton());
});

test("the keyboard alone: Down from the Captions row is the Narrator row, Right opens a submenu, Left goes back, Escape gives the focus back", async () => {
  const { page } = await settingsPage(memory(), pageVoices("en"));
  shown(() => {
    settingsButton().focus();
  });
  click(settingsButton());
  expect(document.activeElement).toBe(item("captions"));
  expect(press(item("captions"), "ArrowDown")).toBe(true);
  expect(document.activeElement).toBe(item("narrator"));
  expect(item("narrator").getAttribute("aria-haspopup")).toBe("dialog");
  expect(press(item("narrator"), "ArrowUp")).toBe(true);
  expect(document.activeElement).toBe(item("captions"));
  expect(press(item("captions"), "ArrowRight")).toBe(true);
  expect(menu().getAttribute("aria-label")).toBe("Captions");
  expect(document.activeElement).toBe(item("show:on"));
  expect(press(item("show:on"), "ArrowLeft")).toBe(true);
  expect(document.activeElement).toBe(item("captions"));
  expect(press(item("captions"), "Escape")).toBe(true);
  expect(page.ui.state.menu).toEqual({ open: false });
  expect(settingsButton().getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(settingsButton());
});

test("a pick in a submenu checks it, keeps it, and the reset removes its key", async () => {
  const { page, fake, store } = await settingsPage(memory(), pageVoices("en"));
  click(settingsButton());
  click(item("captions"));
  click(item("size:large"));
  expect(setting(page.ui.state, "captions")).toEqual({ on: true, size: "large" });
  expect(item("size:large").getAttribute("aria-checked")).toBe("true");
  expect(item("show:on").getAttribute("aria-checked")).toBe("true");
  expect(store.entries.get(SETTINGS.captions.key)).toBe('{"on":true,"size":"large"}');
  click(item("reset:captions"));
  expect(store.entries.has(SETTINGS.captions.key)).toBe(false);
  expect(item("captions").querySelector(".value")?.textContent).toBe("Auto · On · Medium");
  click(item("back:captions"));
  click(item("speed"));
  click(item("speed:1.5"));
  expect(fake.calls).toEqual(["speed 1.5"]);
  expect(store.entries.get(SETTINGS.speed.key)).toBe('{"speed":1.5}');
  expect(item("speed").getAttribute("aria-label")).toBe("Speed: 1.5×");
});

test("the Narrator row shows the setting: 'Auto · <recommended>', or the name of the picked voice", async () => {
  const { page } = await settingsPage(memory(), pageVoices("en"));
  onMaeve(page);
  expect(item("narrator").hidden).toBe(false);
  expect(item("narrator").querySelector(".value")?.textContent).toBe("Auto · Maeve");
  expect(item("narrator").getAttribute("aria-label")).toBe("Narrator: Auto · Maeve");
  expect(item("narrator").getAttribute("title")).toBe("Narrator: Auto · Maeve");
  shown(() => {
    page.send({
      type: "kept",
      settings: { ...page.ui.state.settings, narrator: viewer("phonon/hugh") },
    });
  });
  expect(item("narrator").getAttribute("aria-label")).toBe("Narrator: Hugh");
  shown(() => {
    page.send({
      type: "kept",
      settings: { ...page.ui.state.settings, narrator: viewer("phonon/elodie-rose") },
    });
  });
  // The longest name: the full text is in the name and the tooltip of the row.
  expect(item("narrator").querySelector(".value")?.textContent).toBe("Elodie-Rose");
  expect(item("narrator").getAttribute("title")).toBe("Narrator: Elodie-Rose");
  shown(() => {
    page.send({
      type: "kept",
      settings: { ...page.ui.state.settings, narrator: VIDEO },
    });
    page.send({ type: "video", name: "start-here", theme: { ...maeveTheme, narrator: "aula/aula" } });
  });
  expect(item("narrator").getAttribute("aria-label")).toBe("Narrator: Auto · aula-voice");
});

test("the dialog lists 'Use recommended', then British English with aula-voice first, then American English", async () => {
  const { page } = await settingsPage(memory(), pageVoices("en"));
  onMaeve(page);
  const list = dialog("voices").querySelector(".voices-list");
  if (list == null) throw new Error("the dialog has no list");
  expect(voiceRows()[0]?.getAttribute("aria-label")).toBe("Use recommended (Maeve)");
  const sections = [...list.querySelectorAll("section")];
  expect(sections.map(heading)).toEqual(["British English", "American English"]);
  const first = sections[0]?.querySelector("button");
  expect(first?.getAttribute("aria-label")).toBe("aula-voice (female)");
  // Each voice has its name, its gender and its description.
  const maeve = voiceRow("Maeve (female)");
  const description = document.getElementById(maeve.getAttribute("aria-describedby") ?? "");
  expect(description?.textContent).toMatch(/^A sparky, attentive British English/);
  expect(maeve.dataset["voice"]).toBe("phonon/maeve");
  expect(voiceRow("Hugh (male)").dataset["voice"]).toBe("phonon/hugh");
  // Each voice shows its id after its name; "Use recommended" has no id.
  expect(maeve.querySelector(".voice-name")?.textContent).toBe("Maeve (female) phonon/maeve");
  expect(voiceRow("aula-voice (female)").querySelector(".voice-id")?.textContent).toBe(" aula/aula");
  expect(voiceRows()[0]?.querySelector(".voice-id")).toBeNull();
  // Each voice of English has its row, after "Use recommended" (#1438: the pt-BR voices are not).
  const english = pageVoices("en");
  expect(
    voiceRows()
      .slice(1)
      .map((row) => row.dataset["voice"]),
  ).toEqual(expect.arrayContaining([...english]));
  expect(voiceRows()).toHaveLength(english.length + 1);
});

test("a pt-BR video lists aula-voice and the Phonon 40M voices, each marked non-commercial (#1438)", async () => {
  // The voices of a pt-BR site, with the strings of the English page.
  const { page } = await settingsPage(memory(), pageVoices("pt-br"));
  shown(() => {
    page.send({ type: "video", name: "pt", theme: { ...maeveTheme, narrator: "aula/aula", language: "pt-br" } });
  });
  const list = dialog("voices").querySelector(".voices-list");
  if (list == null) throw new Error("the dialog has no list");
  expect([...list.querySelectorAll("section")].map(heading)).toEqual(["Brazilian Portuguese"]);
  expect(voiceRows()).toHaveLength(14);
  expect(voiceRow("aula-voice (female)").dataset["voice"]).toBe("aula/aula");
  expect(voiceRow("Débora (female, non-commercial)").dataset["voice"]).toBe("phonon/debora");
  expect(voiceRow("Davi (male, non-commercial)").dataset["voice"]).toBe("phonon/davi");
});

test("an es video lists aula-voice and the Phonon 40M es voices, Latin America first, each marked non-commercial (#1440)", async () => {
  // The voices of an es site, with the strings of the English page.
  const { page } = await settingsPage(memory(), pageVoices("es"));
  shown(() => {
    page.send({ type: "video", name: "es", theme: { ...maeveTheme, narrator: "aula/aula", language: "es" } });
  });
  const list = dialog("voices").querySelector(".voices-list");
  if (list == null) throw new Error("the dialog has no list");
  expect([...list.querySelectorAll("section")].map(heading)).toEqual(["Spanish (Latin America)", "Spanish (Spain)"]);
  expect(voiceRows()).toHaveLength(27);
  expect(voiceRow("aula-voice (female)").dataset["voice"]).toBe("aula/aula");
  expect(voiceRow("Rebeca (female, non-commercial)").dataset["voice"]).toBe("phonon/rebeca");
  expect(voiceRow("Borja (male, non-commercial)").dataset["voice"]).toBe("phonon/borja");
  expect(voiceRows().some((row) => row.dataset["voice"] === "phonon/maeve")).toBe(false);
});

test("the row of the setting is the current one", async () => {
  const { page } = await settingsPage(memory(), pageVoices("en"));
  onMaeve(page);
  expect(currentVoices()).toEqual(["Use recommended (Maeve)"]);
  shown(() => {
    page.send({
      type: "kept",
      settings: { ...page.ui.state.settings, narrator: viewer("aula/aula") },
    });
  });
  expect(currentVoices()).toEqual(["aula-voice (female)"]);
  shown(() => {
    page.send({
      type: "kept",
      settings: { ...page.ui.state.settings, narrator: viewer("phonon/hugh") },
    });
  });
  expect(currentVoices()).toEqual(["Hugh (male)"]);
});

test("the Narrator row closes the menu and opens the dialog on the voice of the setting; Escape, Close and the backdrop close it, each giving the focus back", async () => {
  const store = memory();
  store.setItem(SETTINGS.narrator.key, '{"_tag":"picked","narrator":"phonon/hugh"}');
  const { page } = await settingsPage(store, pageVoices("en"));
  const voices = dialog("voices");
  click(settingsButton());
  click(item("narrator"));
  expect(voices.open).toBe(true);
  expect(page.ui.state.menu).toEqual({ open: false });
  expect(settingsButton().getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Hugh (male)");
  // Escape: the browser closes the dialog.
  shown(() => {
    voices.close();
  });
  expect(page.ui.state.dialog).toBe(false);
  expect(voices.open).toBe(false);
  expect(document.activeElement).toBe(settingsButton());
  // "Close".
  click(settingsButton());
  click(item("narrator"));
  expect(voices.open).toBe(true);
  click(voices.querySelector<HTMLElement>(".voices-close") ?? voices);
  expect(page.ui.state.dialog).toBe(false);
  expect(document.activeElement).toBe(settingsButton());
  // A click on the backdrop (the dialog itself).
  click(settingsButton());
  click(item("narrator"));
  expect(voices.open).toBe(true);
  click(voices);
  expect(page.ui.state.dialog).toBe(false);
  expect(voices.open).toBe(false);
  expect(document.activeElement).toBe(settingsButton());
});

test("a pick of a voice closes the dialog, keeps it, and gives the focus back; 'Use recommended' removes its key", async () => {
  const { page, fake, store } = await settingsPage(memory(), pageVoices("en"));
  onMaeve(page);
  click(settingsButton());
  click(item("narrator"));
  click(voiceRow("aula-voice (female)"));
  expect(dialog("voices").open).toBe(false);
  expect(document.activeElement).toBe(settingsButton());
  expect(fake.calls).toEqual(["expect aula/aula", "use aula/aula"]);
  expect(JSON.parse(store.entries.get(SETTINGS.narrator.key) ?? "null")).toEqual({
    _tag: "picked",
    narrator: "aula/aula",
  });
  expect(currentVoices()).toEqual(["aula-voice (female)"]);
  click(settingsButton());
  click(item("narrator"));
  click(voiceRow("Use recommended (Maeve)"));
  // Maeve is a Phonon voice: its files download first, and the setting changes when they are here.
  expect(fake.downloads.map((download) => download.voice)).toEqual(["phonon/maeve"]);
  fake.downloads[0]?.done();
  await settled();
  shown(() => undefined);
  expect(store.entries.has(SETTINGS.narrator.key)).toBe(false);
  expect(currentVoices()).toEqual(["Use recommended (Maeve)"]);
  expect(dialog("voices").open).toBe(false);
});

test("the Appearance row says 'Auto · <mode>', picks keep the viewer's mode, and hides when the video forces a mode", async () => {
  const { page, store } = await settingsPage(memory(), pageVoices("en"));
  shown(() => {
    page.send({ type: "scheme", mode: "dark" });
  });
  expect(item("mode").querySelector(".value")?.textContent).toBe("Auto · Dark");
  expect(item("mode").hidden).toBe(false);
  expect(item("reset:mode").textContent).toBe("Auto: the browser's mode (Dark)");
  expect(checked()).toContain("mode:dark");
  click(settingsButton());
  click(item("advanced"));
  click(item("mode"));
  click(item("mode:light"));
  expect(store.entries.get("aula.mode")).toBe('{"mode":"light"}');
  expect(item("mode").querySelector(".value")?.textContent).toBe("Light");
  expect(item("mode").getAttribute("data-choice")).toBe("viewer");
  shown(() => {
    page.send({
      type: "video",
      name: "night",
      theme: { ...maeveTheme, mode: "dark" },
    });
  });
  expect(item("mode").hidden).toBe(true);
});

test("the Pauses and Music panels: each field has its number, its lowest value and its step, and is not a radio item", async () => {
  const { page } = await settingsPage(memory(), pageVoices("en"));
  shown(() => {
    page.send({
      type: "video",
      name: "slow",
      theme: { ...maeveTheme, pauses: { paragraphPauseSeconds: 3, sentencePauseSeconds: 0.5 } },
    });
  });
  expect(item("pauses").querySelector(".value")?.textContent).toBe("Auto · 3 s · 0.5 s");
  expect(item("mix").querySelector(".value")?.textContent).toBe("Auto · Level -12.6 dB");
  const field = (id: string): HTMLInputElement => {
    const found = item(id);
    if (!(found instanceof HTMLInputElement)) throw new Error(`the ${id} field is not an input`);
    return found;
  };
  expect([field("pause:paragraph").value, field("pause:sentence").value]).toEqual(["3", "0.5"]);
  expect([field("pause:paragraph").min, field("pause:paragraph").step, field("pause:paragraph").tabIndex]).toEqual([
    "0",
    "0.1",
    -1,
  ]);
  expect([field("mix:level").value, field("mix:bass").value, field("mix:hold").value]).toEqual(["-12.6", "-6", "4"]);
  expect(field("mix:level").hasAttribute("min")).toBe(false);
  expect(field("mix:hold").min).toBe("0");
  expect(item("reset:pauses").textContent).toBe("Auto: the video's value (3 s · 0.5 s)");
  expect(item("reset:mix").textContent).toBe("Auto: the video's value (Level -12.6 dB)");
});

test("the Info row of the menu and Info of the context menu open the Info dialog, with the made-with line, no link, and the build tag; Close, Escape and the backdrop close it, each giving the focus back", async () => {
  const { page } = await settingsPage(memory(), pageVoices("en"));
  const info = dialog("info");
  click(settingsButton());
  expect(item("info").textContent.trim()).toBe("Info");
  expect(item("info").getAttribute("aria-haspopup")).toBe("dialog");
  click(item("info"));
  expect(info.open).toBe(true);
  expect(settingsButton().getAttribute("aria-expanded")).toBe("false");
  shown(() => {
    page.playingVoice("phonon/hugh");
  });
  const tag = info.querySelector(".build-tag");
  expect(tag?.textContent).toContain("test-tag");
  expect(tag?.querySelector(".playing-voice")?.textContent).toBe("voice phonon/hugh");
  expect(info.querySelector(".made-with")?.textContent).toBe("Made with aula.");
  expect(info.querySelectorAll("a")).toHaveLength(0);
  // "Close".
  click(info.querySelector<HTMLElement>(".info-close") ?? info);
  expect(info.open).toBe(false);
  expect(page.ui.state.info).toBe(false);
  expect(document.activeElement).toBe(settingsButton());
  // A right-click on the picture: the player's menu, with the focus on its one item; its Info
  // opens the dialog.
  shown(() => {
    const right = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 20, clientY: 10 });
    document.querySelector(".stage")?.dispatchEvent(right);
    expect(right.defaultPrevented).toBe(true);
  });
  const context = document.querySelector<HTMLElement>(".context-menu");
  expect(context?.hidden).toBe(false);
  expect(document.activeElement?.textContent).toBe("Info");
  click(context?.querySelector<HTMLElement>("button") ?? settingsButton());
  expect(context?.hidden).toBe(true);
  expect(info.open).toBe(true);
  // Escape: the browser closes the dialog.
  shown(() => {
    info.close();
  });
  expect(page.ui.state.info).toBe(false);
  expect(info.open).toBe(false);
  expect(document.activeElement).toBe(settingsButton());
  // A click on the backdrop (the dialog itself).
  click(settingsButton());
  click(item("info"));
  expect(info.open).toBe(true);
  click(info);
  expect(page.ui.state.info).toBe(false);
  expect(info.open).toBe(false);
  expect(document.activeElement).toBe(settingsButton());
});
