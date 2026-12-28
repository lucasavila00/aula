import { expect, test } from "vitest";
import { readChapter, renderChapter, videoRun, type ResolvedVideo } from "@beff/aula";
import { estimateNarration } from "aula-engine";

import theme from "../theme.ts";
import chapter from "../one.ts";
import projectTheme from "../../theme.ts";
import { resolvedVideo } from "@beff/aula/test";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

/** The codes of the findings on the narrator's clock of chapter 1 of `project`. */
async function clockCodes(project: ResolvedVideo): Promise<(string | null | undefined)[]> {
  const text = readChapter(project, 1, {}).value;
  if (text == null) throw new Error("the chapter did not read");
  const narration = estimateNarration(tested, project, [text], 1);
  return renderChapter(project, 1, { narration, lint: true }).diagnostics.map((d) => d.code);
}

test("a video turns off slow-move of the project theme with its rules; the same chapter without it warns", async () => {
  await using run = await videoRun(await pageEngine());
  const off = await resolvedVideo({ themes: [projectTheme], theme, chapters: [chapter] });
  expect(off.theme.rules["slow-move"]?.severity).toBe("off");
  expect(await clockCodes(off)).not.toContain("slow-move");

  const on = await resolvedVideo({ themes: [projectTheme], chapters: [chapter] });
  expect(await clockCodes(on)).toContain("slow-move");
});
