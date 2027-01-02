// The lexicon of the theme (#483, #1157): `narration.lexicon` gives each word one reading in all of
// the video. crates/aula-narration tests what the narrator does with it.
import { expect, test } from "vitest";
import { pageEngine } from "aula-engine/test";

import { videoRun } from "../src/commands.ts";
import { m } from "../src/index.ts";

test("a reading with the wrong shape is an error at the call of the theme", async () => {
  await using _run = await videoRun(await pageEngine());
  // Readings from JavaScript with no types.
  for (const [reading, problem] of [
    [{ ipa: "ˈbæd", words: "x" }, " has no field words"],
    [{}, " has no ipa"],
    [{ ipa: 1 }, ": its ipa is not a string"],
    ["tan", " is not an object"],
  ] as const) {
    const part = { narration: { lexicon: { GB: reading } } };
    expect(() => Reflect.apply(m.mergeTheme, undefined, [part])).toThrow(
      `m.mergeTheme: theme.narration.lexicon["GB"]${problem}`,
    );
  }
});
