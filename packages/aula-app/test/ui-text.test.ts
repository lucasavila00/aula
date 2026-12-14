// The strings of the app (#1459): the English catalog (uiStrings of @beff/aula-video) is the
// labels and notes of the settings tables, an unregistered language falls back to English, and
// a pt-BR or es-419 root gets the player, settings and splash text of its language. The English UI itself is
// pinned byte for byte by the suites of the player, the side column and the splash, which run
// on the default (English) strings; catalog parity across languages is checked by the
// catalog's own suite (@beff/aula-video, ui-catalog/catalog.test.ts).

import MARK from "@beff/aula-core/mark.svg?raw";
import { fill, uiStrings } from "@beff/aula-video";
import { expect, test } from "vitest";

import { MENU_OPTIONS, MENU_ROWS } from "../src/settings.ts";
import { splashMarkup, splashScript } from "../src/splash/markup.ts";
import { ISOLATION_ERROR } from "../src/isolation/register.ts";

test("the English strings are the labels and notes of MENU_ROWS and MENU_OPTIONS", () => {
  const english = uiStrings("en");
  const rows: Readonly<Record<string, string>> = english.menu.rows;
  const notes: Readonly<Record<string, string>> = english.menu.notes;
  const noted: readonly (readonly [string, string])[] = Object.entries(MENU_ROWS).flatMap(([id, row]) =>
    "note" in row ? [[id, row.note] as const] : [],
  );
  for (const [id, row] of Object.entries(MENU_ROWS)) expect(rows[id]).toBe(row.label);
  for (const [id, note] of noted) expect(notes[id]).toBe(note);
  for (const groups of Object.values(MENU_OPTIONS)) {
    for (const group of groups) {
      // The speeds are numbers in both languages ("1×"): their label is the data's.
      const options = group.options.filter((option) => !option.id.startsWith("speed:"));
      const catalogOptions: Readonly<Record<string, string>> = english.menu.options;
      for (const option of options) expect(catalogOptions[option.id]).toBe(option.label);
    }
  }
  expect(english.menu.groups.show).toBe(MENU_OPTIONS.captions[0].label);
  expect(english.menu.groups.size).toBe(MENU_OPTIONS.captions[1].label);
  // The early isolation script (narrator/early.ts) throws this constant, inlined into the page
  // before the app loads; the catalog carries the same English, and aula site/aula web rewrite
  // it with the splash (pageInLanguage), so the two never drift apart.
  expect(ISOLATION_ERROR).toBe(english.app.isolationError);
});

test("an unregistered language falls back to English; pt-BR gets Portuguese and es-419 Spanish", () => {
  expect(uiStrings("de").language).toBe("en");
  expect(uiStrings("de").controls.settings).toBe("Settings");
  expect(uiStrings("es-419").language).toBe("es-419");
  expect(uiStrings("en-US").language).toBe("en");
  expect(uiStrings("pt-BR").language).toBe("pt-BR");
  expect(uiStrings("pt-br").language).toBe("pt-BR");
});

test("a pt-BR root gets the Portuguese player, settings and splash text", () => {
  const strings = uiStrings("pt-BR");
  expect(strings.controls.settings).toBe("Configurações");
  expect(strings.controls.play).toBe("Reproduzir");
  expect(strings.menu.rows.captions).toBe("Legendas");
  expect(fill(strings.menu.resetBrowser, { value: "Dark" })).toBe("Automático: o modo do navegador (Dark)");
  expect(fill(strings.waits.voice, { name: "Maeve", percent: 25 })).toBe("Carregando a voz Maeve… 25%");
  expect(fill(strings.waits.speakChapter, { chapter: 2, count: " 1/3 falas" })).toBe(
    "Preparando a fala do capítulo 2… 1/3 falas",
  );
  expect(strings.splash.loadingAula).toBe("Carregando o aula…");
  expect(splashMarkup("pt-BR", MARK)).toContain("Carregando o aula…");
  expect(splashMarkup("pt-BR", MARK)).toContain(">Aplicativo<");
  expect(splashMarkup("pt-BR", MARK)).not.toContain("Loading aula…");
  expect(splashScript("pt-BR")).toContain("O aplicativo não carregou. Recarregue a página.");
  expect(splashMarkup("en", MARK)).toContain("Loading aula…");
  expect(splashScript("en")).toContain("The app did not load. Reload the page.");
});

test("an es-419 root gets the Spanish player, settings and splash text (#1418)", () => {
  const strings = uiStrings("es-419");
  expect(strings.controls.settings).toBe("Configuración");
  expect(strings.menu.rows.captions).toBe("Subtítulos");
  expect(fill(strings.waits.voice, { name: "aula-voice", percent: 25 })).toBe("Cargando la voz aula-voice… 25%");
  expect(splashMarkup("es-419", MARK)).toContain("Cargando aula…");
  expect(splashMarkup("es-419", MARK)).not.toContain("Loading aula…");
  expect(splashScript("es-419")).toContain("La aplicación no cargó. Recarga la página.");
});

test("the English strings are the strings every page showed", () => {
  const english = uiStrings("en");
  expect(english.controls.settings).toBe("Settings");
  expect(english.menu.rows.captions).toBe("Captions");
  expect(fill(english.menu.resetVideo, { value: "On · Medium" })).toBe("Auto: the video's value (On · Medium)");
  expect(fill(english.waits.voice, { name: "Maeve", percent: 25 })).toBe("Loading the voice Maeve… 25%");
  expect(english.splash.loadingAula).toBe("Loading aula…");
});
