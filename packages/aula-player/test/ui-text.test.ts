// The strings of the app (#1459): an unregistered language falls back to English, and
// a pt-BR or es repository gets the player, settings and splash text of its language. The English UI itself is
// pinned byte for byte by the suites of the player, the side column and the splash, which run
// on the default (English) strings; catalog parity across languages is checked by the
// catalog's own suite (aula-video, ui-catalog/catalog.test.ts).

import { fill, uiStrings } from "../src/ui-catalog/index.ts";
import { expect, test } from "vitest";

import { screenBox } from "../src/splash/markup.ts";

test("an unregistered language falls back to English; pt-BR gets Portuguese and es Spanish", () => {
  expect(uiStrings("de").language).toBe("en");
  expect(uiStrings("de").controls.settings).toBe("Settings");
  expect(uiStrings("es").language).toBe("es");
  expect(uiStrings("en-US").language).toBe("en");
  expect(uiStrings("pt-BR").language).toBe("pt-BR");
});

test("a pt-BR repository gets the Portuguese player, settings and splash text", () => {
  const strings = uiStrings("pt-BR");
  expect(strings.controls.settings).toBe("Configurações");
  expect(strings.controls.play).toBe("Reproduzir");
  expect(strings.menu.rows.captions).toBe("Legendas");
  expect(fill(strings.menu.resetBrowser, { value: "Dark" })).toBe("Automático: o modo do navegador (Dark)");
  expect(fill(strings.waits.soundChapter, { chapter: 2 })).toBe("Preparando o som do capítulo 2…");
  expect(strings.splash.loading).toBe("Carregando");
  expect(strings.splash.appDidNotLoad).toBe("O aplicativo não carregou.");
});

test("an es repository gets the Spanish player, settings and splash text (#1418)", () => {
  const strings = uiStrings("es");
  expect(strings.controls.settings).toBe("Configuración");
  expect(strings.menu.rows.captions).toBe("Subtítulos");
  expect(strings.splash.loading).toBe("Cargando");
  expect(strings.splash.appDidNotLoad).toBe("La aplicación no cargó.");
});

test("the box of a loading screen has each string in each language, and no slot (#1943)", () => {
  const markup = screenBox("", "");
  expect(markup).not.toContain("{{aula:");
  for (const language of ["en", "pt-BR", "es"])
    expect(markup).toContain(`<span lang="${language}">${uiStrings(language).splash.appDidNotLoad}</span>`);
});

test("the English strings are the strings every page showed", () => {
  const english = uiStrings("en");
  expect(english.controls.settings).toBe("Settings");
  expect(english.menu.rows.captions).toBe("Captions");
  expect(fill(english.menu.resetVideo, { value: "On · Medium" })).toBe("Auto: the video's value (On · Medium)");
  expect(english.splash.loading).toBe("Loading");
});
