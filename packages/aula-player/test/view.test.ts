import { expect, test } from "vitest";

import { uiStrings } from "../src/ui-catalog/index.ts";
import { waitText } from "../src/view.ts";

const PORTUGUESE = uiStrings("pt-BR");
const ENGLISH = uiStrings("en");

test("the loading indicator says the step in the language of the page (#1459)", () => {
  expect(waitText({ kind: "video" }, PORTUGUESE)).toBe("Carregando o vídeo…");
  expect(waitText({ kind: "picture", chapter: 0 }, PORTUGUESE)).toBe("Carregando a introdução…");
  expect(waitText({ kind: "picture", chapter: 2 }, PORTUGUESE)).toBe("Carregando o capítulo 2…");
  expect(waitText({ kind: "video" }, ENGLISH)).toBe("Loading the video…");
});
