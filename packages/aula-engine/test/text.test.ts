// The text rules take the language of each call: the engine keeps no language between calls.
import { memoryStorage } from "../src/run-storage.ts";
import { expect, test } from "vitest";

import type { Capabilities } from "@beff/diy";
import type { RunStorageCapability } from "../src/run-storage.ts";
import { loadTestEngine } from "./fixtures/run.ts";
import { narrationScript } from "../src/text.ts";
import type { NarrationLanguage } from "../src/generated/interfaces/aula-engine-types.js";
import { countingAssets } from "./fixtures/assets.ts";

/** The narration script of a video with the title "Ten ms" in `language`. */
const script = (capabilities: Capabilities<RunStorageCapability>, language: NarrationLanguage) =>
  narrationScript(
    capabilities,
    {
      titleParts: [{ text: "Ten ms" }],
      theme: { narration: { lexicon: {}, paragraphPauseSeconds: 1, sentencePauseSeconds: 0.5 } },
      language,
    },
    [],
  );

test("the narration script of an en video after a pt-BR one is the first en script", async () => {
  const bag = { assets: countingAssets(), runStorage: memoryStorage() };
  await loadTestEngine(bag);
  const english = script(bag, "en");
  const portuguese = script(bag, "pt-BR");
  expect(portuguese[0]?.[0]?.plain).not.toEqual(english[0]?.[0]?.plain);
  expect(script(bag, "en")).toEqual(english);
});
