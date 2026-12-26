// The default card (`m.card`): it shows while the heading is spoken, then it goes, so nothing of it
// is on the stage when the first move starts.
import { expect, test } from "vitest";

import {
  AulaChapter,
  AulaThumbnail,
  AulaVideo,
  m,
  paragraph,
  readChapter,
  renderChapter,
  say,
  show,
  videoRun,
} from "../src/index.ts";
import { estimateNarration, readScene } from "aula-engine";

import { LAYER } from "./scene.ts";
import { lazy, resolvedVideo } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

test("the card fades out before the first word, and a logo in screen space stays through fadeAll", async () => {
  await using _run = await videoRun(await pageEngine());
  /** What the first move finds in the world, and after its fadeAll. */
  const found: number[] = [];
  const chapter = AulaChapter({
    id: "one",
    heading: say`A buffer for each column set`,
    metaphor: "a sheet",
    ambientMotion: "breathe",
    timeline: () => [
      paragraph({}, {}),
      say`A line ends there, and it then restarts.`,
      show`a dot in place of a square``50%`((s) => {
        found.push(s.getTopLevelMobjects().length);
        s.add(m.Square());
        s.fadeAll();
        found.push(s.getTopLevelMobjects().length);
        s.add(m.Dot());
      }),
    ],
  });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "card",
      music: false,
      title: say`Card`,
      theme: {
        picture: {
          card: (s, heading) => {
            s.addFixedInFrameMobjects(m.Dot().toCorner(m.DR));
            m.card(s, heading);
          },
        },
      },
      chapters: [lazy(chapter)],
    }),
  );
  const read = readChapter(project, 1, {}).value;
  if (read == null) throw new Error("the chapter did not read");
  const narration = estimateNarration(tested, project, [read], 1);
  const drawn = renderChapter(project, 1, { narration });
  expect(drawn.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  if (drawn.value?.scene == null) throw new Error("the chapter did not draw");
  expect(new Set(found)).toEqual(new Set([0]));
  const { layers } = readScene(tested, drawn.value.scene);
  const logo = layers.filter((layer) => (layer.flags & LAYER.FIXED_IN_FRAME) !== 0);
  expect(logo).toHaveLength(1);
  const end = Math.max(...layers.map((layer) => layer.stop));
  expect([logo[0]?.start, logo[0]?.stop]).toEqual([0, end]);
  // The letters of the card are gone 1 second after the last word of the heading.
  const words = narration.cues[0];
  if (words == null) throw new Error("the heading has no cue");
  const gone = words.endFrame / narration.sampleRate + 1;
  const card = layers.filter((layer) => layer.start < 1 && layer !== logo[0]);
  expect(card.length).toBeGreaterThan(20);
  for (const layer of card) expect(layer.stop).toBeLessThan(gone + 0.05);
});
