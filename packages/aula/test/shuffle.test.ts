// `shuffle` gives the same order in each run of a chapter (#406): `check`, `preview`, `export`
// and the web app run the same chapter many times, and each run must draw the same picture.
import { expect, test } from "vitest";

import {
  checkChapter,
  AulaChapter,
  AulaVideo,
  m,
  paragraph,
  readChapter,
  renderChapter,
  say,
  show,
  AulaThumbnail,
  videoRun,
} from "../src/index.ts";
import { estimateNarration, getG2pMemoized, narrationScript } from "aula-engine";
import { resolvedVideo, lazy } from "./test-inputs.ts";
import { nodeEngine } from "../src/node.ts";

/** The engine of the tests. */
const engine = await getG2pMemoized(await nodeEngine());

const theme: m.ThemePart = {
  picture: {
    background: "#000000",
    heading: "#FFFFFF",
    accent: "#FFFF00",
    docked: "#888888",
    headingSize: 52,
    kickerSize: 20,
    dockedSize: 24,
    numberSize: 16,
  },
};

test("shuffle gives the same order in each run of a chapter", async () => {
  await using run = await videoRun(await nodeEngine());
  const orders: string[] = [];
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "shuffle",
      music: false,
      title: say`Shuffle`,
      theme,
      chapters: [
        lazy(
          AulaChapter({
            id: "shuffle",
            heading: say`Shuffle`,
            metaphor: "a deck",
            camera: "off",
            timeline: () => [
              paragraph({}, {}),
              say`Eight squares change their order.`,
              show`the squares shuffle``1s`((s) => {
                const squares: m.Mobject[] = Array.from({ length: 8 }, (_, i) =>
                  m
                    .Square()
                    .scale(0.5)
                    .shift([i * 1.5 - 5.25, 0]),
                );
                const g = m.VGroup(...squares);
                g.shuffle();
                orders.push(g.submobjects.map((x) => squares.indexOf(x)).join(""));
                s.play(m.FadeIn(g));
              }),
            ],
          }),
        ),
      ],
    }),
  );
  expect(checkChapter(project, 1, {}).diagnostics).toEqual([]);
  expect(checkChapter(project, 1, {}).diagnostics).toEqual([]);
  const read = readChapter(project, 1, {});
  if (read.value == null) throw new Error("the chapter did not read");
  const narration = estimateNarration(engine, narrationScript(engine, project, [read.value])[1] ?? [], "en");
  expect(renderChapter(project, 1, { narration }).diagnostics).toEqual([]);
  // Two checks, and the drawing of the render: each move runs once in a drawing.
  expect(orders.length).toBe(3);
  expect(new Set(orders).size).toBe(1);
  expect(orders[0]).not.toBe("01234567");
});
