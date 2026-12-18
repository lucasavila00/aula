import { describe, expect, test } from "vitest";

import { uiStrings } from "../src/ui-catalog/index.ts";
import { placeLabel, placeState, seekText, waitText } from "../src/view.ts";

const PORTUGUESE = uiStrings("pt-BR");
const ENGLISH = uiStrings("en");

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
    expect(waitText({ kind: "voice", name: "Maeve", received: 1, total: 4 }, PORTUGUESE)).toBe(
      "Carregando a voz Maeve… 25%",
    );
    expect(waitText({ kind: "draw", chapter: 0 }, PORTUGUESE)).toBe("Desenhando a capa do título…");
    expect(waitText({ kind: "draw", chapter: 2 }, PORTUGUESE)).toBe("Desenhando o capítulo 2…");
    // English, passed explicitly, is exactly as before.
    expect(waitText({ kind: "build" }, ENGLISH)).toBe("Building the video…");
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
