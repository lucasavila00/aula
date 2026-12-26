// The lexicon of the theme (#483, #1157): `AulaVideo({ theme: { narration: { lexicon } } })` gives each word one reading in all of
// the video. crates/aula-narration tests what the narrator does with it.
import path from "node:path";

import { expect, test } from "vitest";
import { stackFrames } from "aula-engine";
import { pageEngine } from "aula-engine/test";

import { checkLexicon, AulaThumbnail, AulaVideo, m, say, videoRun } from "../src/index.ts";
import { resolvedVideo } from "./test-inputs.ts";

/** The root bag of the tests. */
const tested = await pageEngine();

/** The line of the call to `here`, in this file. */
const here = (): number => stackFrames(tested, new Error("here"))[1]?.line ?? 0;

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

test("aula check: a reading with the wrong shape is an error at AulaVideo", async () => {
  await using _run = await videoRun(await pageEngine());
  const line = here() + 1;
  const defined = AulaVideo({
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
    id: "words",
    music: false,
    title: say`Words`,
    chapters: [],
    theme: {
      narration: {
        lexicon: {
          aula: { say: "owlah" },
        },
      },
    },
  });
  const project = await resolvedVideo(defined);
  // Readings from JavaScript with no types.
  for (const [word, reading] of [
    ["bad", { say: "bad", words: "x" }],
    ["Manim", {}],
    ["sin", { say: 1 }],
    ["tan", "tan"],
  ] as const) {
    Reflect.set(project.theme.narration.lexicon, word, reading);
  }
  expect(checkLexicon(project, { host }).map((d) => [d.severity, d.message, ...at(d)])).toEqual(
    [
      'lexicon: the reading of "bad": "words" is not a key of a reading (say)',
      'lexicon: the reading of "Manim": it has no say',
      'lexicon: the reading of "sin": its say is not a string',
      'lexicon: the reading of "tan": it is not an object',
    ].map((message) => ["error", message, "lexicon.test.ts", line]),
  );
});
