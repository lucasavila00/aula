// The default card (`m.card`): its layout, and the gap between the chapter number and
// the heading on each frame while the heading docks (issue #333). The overlap check of the
// engine runs only on the last frame of each play, and `aula check` draws no frame inside a
// play, so only this test sees the frames of the dock.
import { expect, test } from "vitest";

import {
  AulaChapter,
  AulaVideo,
  m,
  paragraph,
  readChapter,
  renderChapter,
  say,
  show,
  type Card,
  type Heading,
  AulaThumbnail,
  videoRun,
} from "../src/index.ts";
import { estimateNarration, narrationScript, readScene } from "aula-engine";

import { card, chapterCard, dockedHeading, NUMBER_GAP } from "../src/card.ts";
import { KIND } from "./scene.ts";
import { lazy, resolvedVideo } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

/** The heading of #333: 28 characters. */
const LONG = say`A buffer for each column set`;

/** One frame where the number shows: its gap after the heading and its opacity. */
interface Seen {
  gap: number;
  opacity: number;
}

/** Draws chapter 3 of 4, with the heading `LONG`, with the card `played`. On each frame, an
 * updater measures the gap from the end of the heading to the number. The chrome of the
 * card gives the two objects: the card (its heading first) and the number. `stored` is the number of
 * the segments of the scene that keep the look of a shape on each frame. */
async function frames(played: Card): Promise<{ seen: Seen[]; stored: number }> {
  const seen: Seen[] = [];
  const watched: Card = (s, heading) => {
    let chrome: m.Mobject[] = [];
    const watch = m.VGroup().addUpdater(() => {
      const [big, number] = chrome;
      const title = big?.submobjects[0];
      if (title == null || number == null) return;
      const opacity = number.getFamily().at(-1)?.getFillOpacity() ?? 0;
      if (opacity > 0) seen.push({ gap: number.getLeft()[0] - title.getRight()[0], opacity });
    });
    s.add(watch);
    const chromeOf = (...mobjects: m.Mobject[]): void => {
      chrome = mobjects;
      heading.chrome(...mobjects);
    };
    played(s, { ...heading, chrome: chromeOf });
  };
  const chapters = [say`Chapter 1`, say`Chapter 2`, LONG, say`Chapter 4`].map((heading, i) =>
    AulaChapter({
      id: `chapter-${String(i + 1)}`,
      heading,
      metaphor: "a sheet",
      camera: "off",
      timeline: () => [
        paragraph({}, {}),
        say`A line ends there, and it then restarts.`,
        show`nothing moves``25%`(() => {}),
      ],
    }),
  );
  // The default theme: the project gives none.
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "gaps",
      music: false,
      title: say`Gaps`,
      theme: { picture: { card: watched } },
      chapters: chapters.map(lazy),
    }),
  );
  const texts = [1, 2, 3, 4].map((i) => {
    const read = readChapter(project, i, {});
    if (read.value == null) throw new Error(`chapter ${i} did not read`);
    return read.value;
  });
  const narration = estimateNarration(tested, narrationScript(tested, project, texts)[3] ?? [], "en");
  const drawn = renderChapter(project, 3, { narration });
  expect(drawn.diagnostics.filter((d) => d.severity === "error" && d.code !== "slide-empty")).toEqual([]);
  if (drawn.value == null) throw new Error("the chapter did not draw");
  const segments = readScene(tested, drawn.value.scene).layers.flatMap((layer) => layer.segments);
  return { seen, stored: segments.filter((s) => s.kind === KIND.RAW).length };
}

test("the number keeps its gap while a long heading docks, and the scene stores no frame of it", async () => {
  await using _run = await videoRun(await pageEngine());
  const { seen, stored } = await frames(card);
  expect(stored).toBe(0);
  // The frames of the dock, where the number fades in.
  const docking = seen.filter((f) => f.opacity < 0.999);
  expect(docking.length).toBeGreaterThanOrEqual(3);
  for (const f of seen) expect(f.gap).toBeGreaterThan(NUMBER_GAP - 0.05);
  expect(seen.at(-1)?.gap).toBeCloseTo(NUMBER_GAP, 6);
});

/** Held, then smooth progress over the second half of an animation. */
function secondHalf(t: number): number {
  return m.smooth(Math.max(2 * t - 1, 0));
}

/** A card with the defect of #333: the number fades in at its docked place, while the heading still
 * shrinks. Only the dock: the big card shows at once. */
const defect: Card = (s: m.Scene, heading: Heading) => {
  const number = `${String(heading.chapter).padStart(2, "0")} / ${String(heading.count).padStart(2, "0")}`;
  const big = chapterCard(heading.title, number, heading.theme);
  s.wait(Math.max(0, heading.end + 0.3 - s.time));
  heading.chrome(big);
  s.add(big);
  const small = dockedHeading(heading.title, number, heading.theme);
  const [title, tag] = [big.submobjects[0], small.submobjects[1]];
  if (title == null || tag == null) throw new Error("the card has no heading");
  heading.chrome(big, tag);
  s.play(m.Transform(title, small.submobjects[0] ?? small), m.FadeIn(tag, { rateFunc: secondHalf }), {
    runTime: 0.7,
  });
};

test("the test sees a number that fades in at its docked place (the defect of #333)", async () => {
  await using _run = await videoRun(await pageEngine());
  const gaps = (await frames(defect)).seen.map((f) => f.gap);
  expect(Math.min(...gaps)).toBeLessThan(NUMBER_GAP - 0.05);
});
