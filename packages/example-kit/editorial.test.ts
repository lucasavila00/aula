import { expect, test } from "vitest";
import { defineChapter, m, readChapter, renderChapter, say, show } from "@beff/lonim";
import { estimateNarration } from "@beff/lonim/text";

import { kit, theme } from "./index.ts";

/** The kit warnings of a one-chapter video: reading it (the text rules of `check`) and running its
 * code on the estimated narration (the chapter checks of `check`) report the same ones. */
function warnings(chapter: ReturnType<typeof defineChapter>): string[] {
  const read = readChapter(chapter, { theme });
  const metaJson = estimateNarration("A video", [read.text]);
  const render = renderChapter(chapter, { theme, metaJson, lint: true });
  const kitOf = (run: { diagnostics: typeof read.diagnostics }): string[] =>
    run.diagnostics
      .filter((d) => d.code.startsWith("W-KIT-"))
      .map((d) => `${d.code} line ${String(d.location?.line)}: ${d.message}`);
  expect(kitOf(render)).toEqual(kitOf(read));
  return kitOf(read);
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
  const messages = warnings(chapter);
  for (const want of [
    "W-KIT-NO-MECHANISM line 28: the paragraph has no mechanism",
    "W-KIT-NO-SOURCES",
    'label repeats the narration: "owns its loans"',
    'label over 3 words: "one two three four"',
    'W-KIT-SLIDE-PATTERN line 34: slide pattern ("caption")',
    "dashed shape without an attribution label",
    "must end with a recap paragraph",
  ]) {
    expect(messages.join("\n")).toContain(want);
  }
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
  expect(warnings(chapter)).toEqual([]);
});

test("attribution labels", () => {
  const labels = ["Smith's view", "IMF’s", "expected forecast", "schematic units", "alleged fraud"];
  expect(labels.filter((label) => !kit.isAttribution(label))).toEqual([]);
  expect(kit.isAttribution("deposits")).toBe(false);
});
