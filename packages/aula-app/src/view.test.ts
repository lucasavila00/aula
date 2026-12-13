import { describe, expect, test } from "vitest";

import { uiStrings } from "@beff/aula-video";
import { placeLabel, placeState, seekText, waitText } from "./view.ts";

const PORTUGUESE = uiStrings("pt-BR");

describe("the seek bar in words (#1025)", () => {
  const moment = {
    ready: [
      { start: 0, end: 6 },
      { start: 12, end: 16 },
    ],
    making: { start: 6, end: 8, wait: { kind: "speak", chapter: 1, done: 1, total: 3 } as const },
  };

  test("the tooltip says the state of a place: ready, being made, or not made yet", () => {
    expect(placeState(moment, 1, uiStrings("en"))).toBe("Ready");
    expect(placeState(moment, 13, uiStrings("en"))).toBe("Ready");
    expect(placeState(moment, 7, uiStrings("en"))).toBe("Making the speech of chapter 1… 1/3 cues");
    expect(placeState(moment, 9, uiStrings("en"))).toBe("Not made yet");
    expect(placeState({ ...moment, making: null }, 7, uiStrings("en"))).toBe("Not made yet");
  });

  test("the label of the seek bar gives the time of a place, the title of its chapter and its state (#1039)", () => {
    const chapters = [
      { title: "Title", start: 0 },
      { title: "The bundle", start: 10 },
    ];
    expect(placeLabel(moment, chapters, 1, uiStrings("en"))).toBe("0:01 · Title · Ready");
    expect(placeLabel(moment, chapters, 13, uiStrings("en"))).toBe("0:13 · The bundle · Ready");
    expect(placeLabel(moment, chapters, 9, uiStrings("en"))).toBe("0:09 · Title · Not made yet");
    // Before the chapters are known, the label has no chapter.
    expect(placeLabel(moment, [], 9, uiStrings("en"))).toBe("0:09 · Not made yet");
  });

  test("the slider text says how far ready sound goes from the position", () => {
    expect(seekText(80, 365, 130, uiStrings("en"))).toBe("1:20 of 6:05, ready to 2:10");
    expect(seekText(80, 365, 80, uiStrings("en"))).toBe("1:20 of 6:05, not ready");
  });
});

describe("the waits and the seek bar in Portuguese (#1459)", () => {
  const moment = {
    ready: [
      { start: 0, end: 6 },
      { start: 12, end: 16 },
    ],
    making: { start: 6, end: 8, wait: { kind: "speak", chapter: 1, done: 1, total: 3 } as const },
  };

  test("the loading indicator says the step in Portuguese", () => {
    expect(waitText({ kind: "build" }, PORTUGUESE)).toBe("Montando o vídeo…");
    expect(waitText({ kind: "voice", voice: "phonon/maeve", received: 1, total: 4 }, PORTUGUESE)).toBe(
      "Carregando a voz Maeve… 25%",
    );
    expect(waitText({ kind: "draw", chapter: 0 }, PORTUGUESE)).toBe("Desenhando a capa do título…");
    expect(waitText({ kind: "draw", chapter: 2 }, PORTUGUESE)).toBe("Desenhando o capítulo 2…");
    // English is the default, exactly as before.
    expect(waitText({ kind: "build" }, uiStrings("en"))).toBe("Building the video…");
  });

  test("the tooltip and the slider text are in Portuguese", () => {
    expect(placeState(moment, 1, PORTUGUESE)).toBe("Pronto");
    expect(placeState(moment, 7, PORTUGUESE)).toBe("Preparando a fala do capítulo 1… 1/3 falas");
    expect(placeState(moment, 9, PORTUGUESE)).toBe("Ainda não pronto");
    expect(placeLabel(moment, [{ title: "O pacote", start: 10 }], 13, PORTUGUESE)).toBe("0:13 · O pacote · Pronto");
    expect(seekText(80, 365, 130, PORTUGUESE)).toBe("1:20 de 6:05, pronto até 2:10");
    expect(seekText(80, 365, 80, PORTUGUESE)).toBe("1:20 de 6:05, não pronto");
  });
});
