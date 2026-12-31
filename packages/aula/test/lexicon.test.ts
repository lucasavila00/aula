// The lexicon of the theme (#483, #1157): `narration.lexicon` gives each word one reading in all of
// the video. crates/aula-narration tests what the narrator does with it.
import path from "node:path";

import { expect, test } from "vitest";
import { stackFrames } from "aula-engine";
import { pageEngine } from "aula-engine/test";

import { checkLexicon, videoRun } from "../src/commands.ts";
import { resolvedVideo } from "./test-inputs.ts";

/** The root bag of the tests. */
const tested = await pageEngine();

/** Diagnostics name this file by its base name. */
const host = {
  frames: (made: Error) => stackFrames(tested, made),
  name: (file: string) => path.basename(file),
  exists: () => true,
};

/** The file and the line of a diagnostic. */
const at = (d: { location?: { file: string; line: number } | undefined | null }) => [
  d.location?.file,
  d.location?.line,
];

test("aula check: a reading with the wrong shape is an error at the title in aula.json", async () => {
  await using _run = await videoRun(await pageEngine());
  const project = await resolvedVideo({
    theme: {
      narration: {
        lexicon: {
          aula: { ipa: "ˈaʊlə" },
        },
      },
    },
  });
  // Readings from JavaScript with no types.
  for (const [word, reading] of [
    ["bad", { ipa: "ˈbæd", words: "x" }],
    ["Manim", {}],
    ["sin", { ipa: 1 }],
    ["tan", "tan"],
  ] as const) {
    Reflect.set(project.theme.narration.lexicon, word, reading);
  }
  expect(checkLexicon(project, { host }).map((d) => [d.severity, d.message, ...at(d)])).toEqual(
    [
      'lexicon: the reading of "bad": "words" is not a key of a reading (ipa)',
      'lexicon: the reading of "Manim": it has no ipa',
      'lexicon: the reading of "sin": its ipa is not a string',
      'lexicon: the reading of "tan": it is not an object',
    ].map((message) => ["error", message, "aula.json", 1]),
  );
});
