// The rule of the light and the focus of the camera: a text that the narrator says is not dark and not blurred
// in some part of that say.
import { expect, test } from "vitest";

import {
  AulaChapter,
  AulaThumbnail,
  AulaVideo,
  checkChapter,
  m,
  paragraph,
  say,
  show,
  type TimelineItem,
  videoRun,
} from "@beff/aula";
import { lazy, resolvedVideo } from "@beff/aula/test";
import { pageEngine } from "aula-engine/test";

import { rules } from "../../src/rules/index.ts";

/** What `unlit-text` finds in a chapter with the labels "valve" and "pump". */
async function findings(timeline: (valve: m.Mobject, pump: m.Mobject) => TimelineItem[]): Promise<string[]> {
  await using _run = await videoRun(await pageEngine());
  const chapter = AulaChapter({
    id: "light",
    heading: say`Light`,
    metaphor: "a lamp",
    ambientMotion: "off",
    timeline: () => timeline(m.Text("Valve").shift([-3, 0]), m.Text("pump").shift([3, 0])),
  });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "light",
      music: false,
      title: say`Light`,
      theme: { rules: { "unlit-text": rules["unlit-text"] } },
      chapters: [lazy(chapter)],
    }),
  );
  return checkChapter(project, 1, {})
    .diagnostics.filter((d) => d.code === "unlit-text")
    .map((d) => d.message);
}

test("a text that the narrator says and that is dark is a warning", async () => {
  expect(
    await findings((valve, pump) => [
      paragraph({}, {}),
      say`The valve is next to the pump.`,
      show`the labels come in``25%`((s) => s.play(m.FadeIn(valve), m.FadeIn(pump))),
      say`The valve opens.`,
      show`the light comes on the valve``25%`((s) => s.play(s.camera.autoLight(valve))),
      paragraph({}, {}),
      say`Then the pump, starts.`,
      say`The valve sends water to the pump.`,
      show`the light goes to the pump``25%`((s) => s.play(s.camera.autoLight(pump))),
      say`The pumps stop, and the valve closes.`,
      show`the light goes back``25%`((s) => s.play(m.Restore(s.camera.light))),
      say`The valve and the pump are good.`,
    ]),
  ).toEqual(['the narrator says "pump", which is on the screen and dark or blurred']);
});

test("a text that the narrator says and that is blurred is a warning", async () => {
  expect(
    await findings((valve, pump) => [
      paragraph({}, {}),
      say`The valve is next to the pump.`,
      show`the labels come in``25%`((s) => s.play(m.FadeIn(valve), m.FadeIn(pump))),
      say`The valve opens.`,
      show`the focus comes on the valve``25%`((s) => s.play(s.camera.autoFocus(valve))),
      say`Then the pump starts.`,
      say`The pump sends water to the valve.`,
      show`the focus goes back``25%`((s) => s.play(m.Restore(s.camera.focus))),
      say`The valve and the pump are good.`,
    ]),
  ).toEqual(['the narrator says "pump", which is on the screen and dark or blurred']);
});
