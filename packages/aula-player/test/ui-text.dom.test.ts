// A pt-BR page (#1459): the data element of the page names the language of its project, and the
// player, the settings menu and dialogs, the side column and the error screens show their text
// in Portuguese. An en page (the default of every other suite) shows the English text exactly
// as before.

import { afterEach, expect, test, vi } from "vitest";

import { showCrash } from "../src/crash.ts";
import { playlistListing, video } from "./fixtures/listing.ts";
import { openPage, showSync, type TestPage } from "./fixtures/page.ts";
import { pageData } from "../src/page-data.ts";
import { voices } from "./fixtures/voices.ts";
import { uiStrings } from "../src/ui-catalog/index.ts";

import { VIDEO, type VideoTheme } from "../src/settings.ts";

const PORTUGUESE = uiStrings("pt-BR");
const ENGLISH = uiStrings("en");

let open: TestPage | null | undefined = null;
afterEach(() => {
  open?.root.unmount();
  open = null;
});

/** A fake document whose data element holds `data`. */
const documentOf = (data: string) => ({
  baseURI: "https://host.example/site/",
  getElementById: () => ({ textContent: data }),
});

test("the language of the page's data picks the text: pt-BR gets Portuguese, en gets English, absent is an error", () => {
  const weights = {
    path: "sha/aula-voice.avw",
    url: "https://voice.example/sha/aula-voice.avw",
    key: "aula-voice.avw",
  };
  const base = {
    list: "site-ab.json",
    live: { ...weights, bytes: 3, sha256: "sha" },
    version: "ab",
    files: "aula-mix/",
    videos: {},
  };
  expect(pageData(documentOf(JSON.stringify({ ...base, language: "pt-BR" })))).toMatchObject({ language: "pt-BR" });
  expect(uiStrings(pageData(documentOf(JSON.stringify({ ...base, language: "pt-BR" }))).language)).toEqual(PORTUGUESE);
  expect(uiStrings(pageData(documentOf(JSON.stringify({ ...base, language: "en" }))).language)).toEqual(ENGLISH);
  // No declared language, no page: the parse error of the page's data, not a silent English assumption.
  expect(() => pageData(documentOf(JSON.stringify(base)))).toThrow(/\(language\) expected one of/);
});

const COURSE = playlistListing("Curso", [video("intro", "Intro"), video("rates", "Rates")]);

test("a pt-BR page: Portuguese controls, settings, side column and view labels", async () => {
  open = await openPage("intro/", {}, undefined, [], "pt-BR");
  const page = open.page;
  const theme: VideoTheme = {
    language: "pt-BR",
    captions: { on: true, size: "medium", colors: "white-on-dark" },
  };
  showSync(() => {
    page.send({ type: "video", name: "intro", theme });
    page.send({
      type: "offer narrators",
      offered: { initial: "aula/dora-pt", voices: voices(["aula/dora-pt", "aula/george"]) },
      narrator: VIDEO,
    });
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
  // The side column: the view switch (three links and the button of the Markdown) and the tabs.
  expect([...document.querySelectorAll(".views [role=tab]")].map((tab) => tab.textContent)).toEqual([
    "Vídeo",
    "Artigo",
    "Slides",
    "Markdown",
  ]);
  expect([...document.querySelectorAll(".tabs [role=tab]")].map((tab) => tab.textContent)).toEqual([
    "Capítulos",
    "Transcrição",
  ]);
  // The settings menu and the dialog of the voices.
  showSync(() => page.settings.click());
  const captions = document.querySelector<HTMLElement>("[data-open=captions]");
  expect(captions?.querySelector(".name")?.textContent).toBe("Legendas");
  expect(captions?.getAttribute("aria-label")).toBe("Legendas: Automático · Ligado · Médio");
  document.querySelector<HTMLElement>("[data-open=narrator]")?.click();
  const dialog = await vi.waitFor(() => {
    const found = document.querySelector(".dialogs [role=dialog]");
    if (found == null) throw new Error("the dialog of the voices is not open");
    return found;
  });
  expect(dialog.querySelector("h2")?.textContent).toBe("Narrador");
  expect(dialog.querySelector('[data-voice=""]')?.getAttribute("aria-label")).toBe("Usar o inicial (Dora)");
  expect(dialog.textContent).toContain("Português brasileiro");
});

test("a pt-BR page: the error screen in Portuguese", async () => {
  open = await openPage("intro/", {}, undefined, [], "pt-BR");
  showCrash(
    document,
    { message: "boom", place: "a.ts:1:1", stack: ["at a.ts:1:1"] },
    { reload: () => undefined, report: () => "report", copy: () => Promise.resolve() },
    PORTUGUESE,
  );
  expect(document.querySelector(".crash h1")?.textContent).toBe("O aplicativo parou por causa de um erro.");
  expect(document.querySelector(".crash .reload")?.textContent).toBe("Recarregar");
  expect(document.querySelector(".crash .report button")?.textContent).toBe("Relatório de bug");
  expect(document.querySelector(".crash .copy")?.textContent).toBe("Copiar um relatório de bug");
  expect(document.querySelector(".crash .place")?.textContent).toBe("em a.ts:1:1");
});
