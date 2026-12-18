// The text rules take the language of each call: the engine keeps no language between calls.
import { memoryStorage } from "../src/run-storage.ts";
import { expect, test } from "vitest";

import { openTestRun } from "./fixtures/run.ts";
import { narrationScript } from "../src/text.ts";
import type { NarrationLanguage } from "../src/generated/interfaces/aula-engine-types.js";
import { countingAssets } from "./fixtures/assets.ts";

/** The narration script of a video with the title "Ten ms" in `language`. */
const script = (language: NarrationLanguage) =>
  narrationScript(
    {
      titleParts: [{ text: "Ten ms" }],
      theme: { narration: { lexicon: {}, paragraphPauseSeconds: 1, sentencePauseSeconds: 0.5 } },
      language,
    },
    [],
  );

test("the narration script of an en video after a pt-BR one is the first en script", async () => {
  const bag = { assets: countingAssets(), runStorage: memoryStorage() };
  await using run = await openTestRun(bag);
  const english = script("en");
  const portuguese = script("pt-br");
  expect(portuguese[0]?.[0]?.plain).not.toEqual(english[0]?.[0]?.plain);
  expect(script("en")).toEqual(english);
});
