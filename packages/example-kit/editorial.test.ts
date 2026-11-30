import { expect, test } from "vitest";
import { defineScene, m, runScene } from "@beff/lonim";
import { estimateNarration } from "@beff/lonim/text";

import { kit, theme } from "./index.ts";

/** The `W-LINT-COMPONENT` messages of a one-chapter video, linted on the estimated narration.
 * Kit checks run on held stills: each scene ends with one. */
function lint(scene: ReturnType<typeof defineScene>): string[] {
  const text = runScene(scene, { kind: "text", theme, chapter: 1, count: 2 }).text;
  const metaJson = estimateNarration("A video", [text]);
  const run = runScene(scene, { kind: "render", theme, metaJson, chapter: 1, name: "a", fps: 15, lint: true, text });
  return run.diagnostics.filter((d) => d.code === "W-LINT-COMPONENT").map((d) => d.message);
}

test("the editorial rules are kit checks", () => {
  const scene = defineScene({ heading: "A bank", metaphor: "the sheet" }, (s) => {
    kit.paragraph(s, { sources: [], mechanism: "", labels: ["owns its loans", "one two three four"] });
    s.say("A bank owns its loans and its cash, and it owes the deposits of its savers to them.");
    s.show("a caption under a dashed box");
    s.play(m.FadeIn(m.Rectangle({ width: 9.0, height: 4.0 })), { runTime: 0.5 });
  });
  const messages = lint(scene);
  for (const want of [
    "no mechanism",
    "no sources",
    'label repeats the narration: "owns its loans"',
    'label over 3 words: "one two three four"',
    'slide pattern ("caption")',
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
  expect(lint(scene)).toEqual([]);
});

test("attribution labels", () => {
  const labels = ["Smith's view", "IMF’s", "expected forecast", "schematic units", "alleged fraud"];
  expect(labels.filter((label) => !kit.isAttribution(label))).toEqual([]);
  expect(kit.isAttribution("deposits")).toBe(false);
});
