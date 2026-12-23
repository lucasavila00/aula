import { expect, test } from "vitest";
import {
  AulaThumbnail,
  AulaVideo,
  m,
  readChapter,
  renderChapter,
  resolveChapters,
  resolveVideo,
  say,
  videoRun,
  type ResolvedVideo,
} from "@beff/aula";
import { estimateNarration, narrationScript } from "aula-engine";
import { theme } from "../../../examples/example-kit/index.ts";

import ruleOff from "../index.ts";
import chapter from "../one.ts";
import repositoryTheme from "../../theme.ts";
import { EN, lazy } from "../../test/test-inputs.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

/** The codes of the findings on the narrator's clock of chapter 1 of `project`. */
async function clockCodes(project: ResolvedVideo): Promise<(string | null | undefined)[]> {
  const text = readChapter(project, 1, {}).value;
  if (text == null) throw new Error("the chapter did not read");
  const narration = estimateNarration(tested, narrationScript(tested, project, [text])[1] ?? [], "en");
  return renderChapter(project, 1, { voice: "aula/george", narration, lint: true }).diagnostics.map((d) => d.code);
}

test("a video turns off slow-move of the repository theme with its rules; the same chapter without it warns", async () => {
  await using run = await videoRun(await pageEngine());
  const resolved = (video: AulaVideo) => resolveChapters(resolveVideo(video, { ...EN, repositoryTheme }));
  const off = await resolved(ruleOff);
  expect(off.theme.rules["slow-move"]?.severity).toBe("off");
  expect(await clockCodes(off)).not.toContain("slow-move");

  const on = await resolved(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "rule-on",
      music: false,
      title: say`Rule on`,
      theme,
      chapters: [lazy(chapter)],
    }),
  );
  expect(await clockCodes(on)).toContain("slow-move");
});
