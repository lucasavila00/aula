// A pt-BR page (#1459): the hosts element of the page names the language of its root, and the
// player, the settings menu and dialogs, the side column and the error screens show their text
// in Portuguese. An en page (the default of every other suite) shows the English text exactly
// as before.

import { afterEach, expect, test } from "vitest";

import { showCrash, showStale } from "../src/crash.ts";
import { seriesListing, video } from "./fixtures/listing.ts";
import { openPage, shown, type TestPage } from "./fixtures/page.ts";
import { pageHosts } from "../src/hosts.ts";
import { uiStrings } from "aula-site";

import type { VideoTheme } from "../src/settings.ts";

const PORTUGUESE = uiStrings("pt-BR");
const ENGLISH = uiStrings("en");

let open: TestPage | null | undefined = null;
afterEach(() => {
  open?.root.unmount();
  open = null;
});

/** A fake document whose hosts element holds `hosts`. */
const documentOf = (hosts: string) => ({
  baseURI: "https://host.example/site/",
  getElementById: () => ({ textContent: hosts }),
});

test("the language of the hosts element picks the text: pt-BR gets Portuguese, en gets English, absent is an error", () => {
  const base = {
    voice: "https://voice.example/",
    music: "https://music.example/",
    phonon: "https://phonon.example/",
    tagger: { "pt-BR": "https://tagger.example/", es: "https://tagger.example/" },
  };
  expect(pageHosts(documentOf(JSON.stringify({ ...base, language: "pt-BR" })))).toMatchObject({ language: "pt-BR" });
  expect(uiStrings(pageHosts(documentOf(JSON.stringify({ ...base, language: "pt-BR" }))).language)).toEqual(PORTUGUESE);
  expect(uiStrings(pageHosts(documentOf(JSON.stringify({ ...base, language: "en" }))).language)).toEqual(ENGLISH);
  // No declared language, no page: the hosts parse error, not a silent English assumption.
  expect(() => pageHosts(documentOf(JSON.stringify(base)))).toThrow(/\(language\) expected one of/);
});

const COURSE = seriesListing("Curso", [
  video("intro", "Intro", ["video", "article"]),
  video("rates", "Rates", ["video"]),
]);

test("a pt-BR page: Portuguese controls, settings, side column and view labels", async () => {
  open = await openPage("intro/", {}, undefined, [], "pt-BR");
  const page = open.page;
  const theme: VideoTheme = {
    narrator: "aula/aula",
    language: "pt-BR",
    captions: { on: true, size: "medium", colors: "white-on-dark" },
    pauses: { paragraphPauseSeconds: 2, sentencePauseSeconds: 1 },
    mode: "viewer",
    page: { accent: { light: "#0B57D0", dark: "#8AB4F8" }, article: true, slides: true },
    background: "#0F1318",
  };
  shown(() => {
    page.send({ type: "video", name: "intro", theme });
    page.siteTitle("Curso");
    page.videos(COURSE);
    page.pick("intro");
    page.chapters(
      [
        { title: "Intro", start: 0 },
        { title: "Um ponto", start: 1 },
      ],
      2,
    );
  });
  // The player (markup.ts, in Portuguese from the first paint).
  expect(document.querySelector(".hint")?.textContent).toBe("Escolha um vídeo.");
  expect(document.querySelector(".settings-button")?.getAttribute("aria-label")).toBe("Configurações");
  expect(document.querySelector(".play")?.getAttribute("aria-label")).toBe("Reproduzir");
  expect(document.querySelector(".fullscreen")?.getAttribute("aria-label")).toBe("Tela cheia");
  // The side column: the view switch and the tabs.
  expect([...document.querySelectorAll(".views a")].map((link) => link.textContent)).toEqual(["Vídeo", "Artigo", "MD"]);
  expect([...document.querySelectorAll(".tabs [role=tab]")].map((tab) => tab.textContent)).toEqual([
    "Capítulos",
    "Transcrição",
  ]);
  // The settings menu and the dialog of the voices.
  shown(() => page.settings.click());
  const captions = document.querySelector<HTMLElement>("[data-open=captions]");
  expect(captions?.querySelector(".name")?.textContent).toBe("Legendas");
  expect(captions?.getAttribute("aria-label")).toBe("Legendas: Automático · Ligado · Médio");
  document.querySelector<HTMLElement>("[data-open=narrator]")?.click();
  const dialog = document.querySelector("dialog.voices");
  expect(dialog?.querySelector("#voices-title")?.textContent).toBe("Narrador");
  expect(dialog?.querySelector('[data-voice=""]')?.getAttribute("aria-label")).toBe("Usar o recomendado (aula-voice)");
  expect(dialog?.textContent).toContain("Português brasileiro");
});

test("a pt-BR page: the stale and error screens in Portuguese", async () => {
  open = await openPage("intro/", {}, undefined, [], "pt-BR");
  showStale(document, { reload: () => undefined }, PORTUGUESE);
  expect(document.querySelector(".crash h1")?.textContent).toBe("Esta página mudou.");
  expect(document.querySelector(".crash .reload")?.textContent).toBe("Recarregar");
  showCrash(
    document,
    { message: "boom", place: "a.ts:1:1", stack: ["at a.ts:1:1"] },
    { reload: () => undefined, report: () => "report", copy: () => Promise.resolve() },
    PORTUGUESE,
  );
  expect(document.querySelector(".crash h1")?.textContent).toBe("O aplicativo parou por causa de um erro.");
  expect(document.querySelector(".crash summary")?.textContent).toBe("Relatório de bug");
  expect(document.querySelector(".crash .copy")?.textContent).toBe("Copiar um relatório de bug");
  expect(document.querySelector(".crash .place")?.textContent).toBe("em a.ts:1:1");
});
