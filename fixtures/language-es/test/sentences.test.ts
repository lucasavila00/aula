// The split of a Spanish cue into sentences (#1418): `¿` and `¡` open a sentence, so each stays
// with the first word of its sentence, and each sentence that one opens starts a new sentence of
// the cue. The script of this example has both.
import { expect, test } from "vitest";
import { resolveChapters, readChapter, resolveVideo, videoRun } from "@beff/aula";
import { stackHost, videoText } from "aula-engine";

import video from "../language-es/index.ts";
import theme from "../theme.ts";
import { narrationScript, pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

test("¿ and ¡ stay with the first word of their sentence", async () => {
  await using run = await videoRun(await pageEngine());
  const project = await resolveChapters(
    resolveVideo(video, {
      id: "language-es",
      projectTheme: theme,
      language: "es",
      warningsAreErrors: false,
    }),
  );
  const texts = project.chapters.map((_, index) => {
    const { value } = readChapter(project, index + 1, {});
    if (value == null) throw new Error(`chapter ${String(index + 1)} did not read`);
    return value;
  });
  const opened: string[] = [];
  const script = narrationScript("es", videoText(project, texts, stackHost(tested)));
  for (const cue of script.flat()) {
    for (const [index, word] of cue.words.entries()) {
      if (!/[¿¡]/u.test(word)) continue;
      // The mark is the first character of its word, and that word starts a sentence of the cue.
      expect({ word, first: /^[¿¡]/u.test(word), starts: cue.sentences.includes(index) }).toEqual({
        word,
        first: true,
        starts: true,
      });
      opened.push(word);
    }
  }
  expect(opened).toEqual(["¿Por", "¡La"]);
});
