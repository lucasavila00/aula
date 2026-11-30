import { expect, test } from "vitest";
import { defineChapter, defineProject, m, readChapter, renderChapter, say, show } from "@beff/lonim";
import { estimateNarration } from "@beff/lonim/text";

import { kit, theme } from "./index.ts";

/** The diagnostics of a one-chapter project: reading it (`check`) and drawing it on the
 * estimated narration (`lint`), each as `<severity> line <n>: <message>`. */
function diagnostics(chapter: ReturnType<typeof defineChapter>): { check: string[]; lint: string[] } {
  const project = defineProject({ title: "A project", article: "", chapters: [chapter] });
  const read = readChapter(project, 1, { theme });
  if (read.value === undefined) throw new Error("the chapter did not read");
  const metaJson = estimateNarration(project.title, [read.value]);
  const render = renderChapter(project, 1, { theme, metaJson, lint: true });
  const lines = (run: { diagnostics: typeof read.diagnostics }): string[] =>
    run.diagnostics.map((d) => `${d.severity} line ${String(d.location?.line)}: ${d.message}`);
  return { check: lines(read), lint: lines(render) };
}

test("the editorial rules are kit checks", () => {
  const chapter = defineChapter({
    heading: "A bank",
    metaphor: "the sheet",
    rows: () => [
      kit.paragraph({ sources: [], mechanism: "", labels: ["owns its loans", "one two three four"] }),
      say("A bank owns its loans and its cash, and it owes the deposits of its savers to them."),
      show("a caption under a dashed box", (s) => {
        s.play(m.FadeIn(m.Rectangle({ width: 9.0, height: 4.0 })), { runTime: 0.5 });
      }),
    ],
  });
  expect(diagnostics(chapter)).toMatchInlineSnapshot(`
    {
      "check": [
        "warning line 36: the paragraph has no mechanism: name the one mechanism that the viewer must understand",
        "warning line 36: the paragraph has no sources (give file paths, or ["recap"])",
        "warning line 36: label repeats the narration: "owns its loans"; use other words",
        "warning line 36: label over 3 words: "one two three four"; make it shorter",
        "warning line 42: slide pattern ("caption"): show it, don't write it",
        "warning line 36: dashed shape without an attribution label: add a label that says whose view it is, such as "Smith's view"",
        "warning line 36: the video must end with a recap paragraph (sources: ["recap"])",
      ],
      "lint": [
        "warning line 41: the move of this say starts 1.1s after its first word",
        "warning line 36: the paragraph has no mechanism: name the one mechanism that the viewer must understand",
        "warning line 36: the paragraph has no sources (give file paths, or ["recap"])",
        "warning line 36: label repeats the narration: "owns its loans"; use other words",
        "warning line 36: label over 3 words: "one two three four"; make it shorter",
        "warning line 42: slide pattern ("caption"): show it, don't write it",
        "warning line 36: dashed shape without an attribution label: add a label that says whose view it is, such as "Smith's view"",
        "warning line 36: the video must end with a recap paragraph (sources: ["recap"])",
      ],
    }
  `);
});

test("a clean recap paragraph passes", () => {
  const chapter = defineChapter({
    heading: "A bank",
    metaphor: "the sheet",
    rows: () => [
      kit.paragraph({ sources: ["recap"], mechanism: "equity is the gap.", labels: ["equity"] }),
      say("So equity is the gap between what the bank owns and what the bank owes to its savers."),
      show("the sheet holds", (s) => {
        s.play(m.FadeIn(m.Rectangle({ width: 9.0, height: 4.0 })), { runTime: 0.5 });
      }),
    ],
  });
  expect(diagnostics(chapter)).toMatchInlineSnapshot(`
    {
      "check": [],
      "lint": [
        "warning line 84: the move of this say starts 1.1s after its first word",
      ],
    }
  `);
});

test("attribution labels", () => {
  const labels = ["Smith's view", "IMF’s", "expected forecast", "schematic units", "alleged fraud"];
  expect(labels.filter((label) => !kit.isAttribution(label))).toEqual([]);
  expect(kit.isAttribution("deposits")).toBe(false);
});
