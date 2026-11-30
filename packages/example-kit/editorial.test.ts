import { expect, test } from "vitest";
import { defineScene, m, runScene } from "@beff/lonim";
import { estimateNarration } from "@beff/lonim/text";

import { kit, theme } from "./index.ts";

/** The kit warnings of a one-chapter video: the text pass (`check`) and the render pass on the
 * estimated narration (`lint`) report the same ones. */
function warnings(scene: ReturnType<typeof defineScene>): string[] {
  const text = runScene(scene, { kind: "text", theme, chapter: 1, count: 2 });
  const metaJson = estimateNarration("A video", [text.text]);
  const render = runScene(scene, {
    kind: "render",
    theme,
    metaJson,
    chapter: 1,
    name: "a",
    fps: 15,
    lint: true,
    text: text.text,
  });
  const kitOf = (run: typeof text): string[] =>
    run.diagnostics
      .filter((d) => d.code.startsWith("W-KIT-"))
      .map((d) => `${d.code} line ${String(d.location?.line)}: ${d.message}`);
  expect(kitOf(render)).toEqual(kitOf(text));
  return kitOf(text);
}

test("the editorial rules are kit checks", () => {
  const scene = defineScene({ heading: "A bank", metaphor: "the sheet" }, (s) => {
    kit.paragraph(s, { sources: [], mechanism: "", labels: ["owns its loans", "one two three four"] });
    s.say("A bank owns its loans and its cash, and it owes the deposits of its savers to them.");
    s.show("a caption under a dashed box");
    s.play(m.FadeIn(m.Rectangle({ width: 9.0, height: 4.0 })), { runTime: 0.5 });
  });
  const messages = warnings(scene);
  for (const want of [
    "W-KIT-NO-MECHANISM line 38: the paragraph has no mechanism",
    "W-KIT-NO-SOURCES",
    'label repeats the narration: "owns its loans"',
    'label over 3 words: "one two three four"',
    'W-KIT-SLIDE-PATTERN line 44: slide pattern ("caption")',
    "dashed shape without an attribution label",
    "must end with a recap paragraph",
  ]) {
    expect(messages.join("\n")).toContain(want);
  }
});

test("a clean recap paragraph passes", () => {
  const scene = defineScene({ heading: "A bank", metaphor: "the sheet" }, (s) => {
    kit.paragraph(s, { sources: ["recap"], mechanism: "equity is the gap.", labels: ["equity"] });
    s.say("So equity is the gap between what the bank owns and what the bank owes to its savers.");
    s.show("the sheet holds");
    s.play(m.FadeIn(m.Rectangle({ width: 9.0, height: 4.0 })), { runTime: 0.5 });
  });
  expect(warnings(scene)).toEqual([]);
});

test("attribution labels", () => {
  const labels = ["Smith's view", "IMF’s", "expected forecast", "schematic units", "alleged fraud"];
  expect(labels.filter((label) => !kit.isAttribution(label))).toEqual([]);
  expect(kit.isAttribution("deposits")).toBe(false);
});
