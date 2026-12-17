// The ink (`theme.picture.ink`, #1212): a text and a shape that give no colour take the ink of
// the video that runs; a colour given on the call wins; outside a run the ink is white.
import { expect, test } from "vitest";

import { AulaThumbnail, AulaVideo, m, say, videoRun } from "../src/index.ts";
import { getG2pMemoized, type Host, stackFrames } from "aula-engine";
import { withProjectFonts } from "../src/chapter-run.ts";
import { resolvedVideo } from "./test-inputs.ts";
import { nodeEngine } from "../src/node.ts";

/** The engine of the tests. */
const engine = await getG2pMemoized(await nodeEngine());

const INK = "#1E2630";

const host: Host = {
  frames: (made: Error) => stackFrames(engine, made),
  name: (file) => file,
  exists: () => true,
  media: () => undefined,
};

const video = await resolvedVideo(
  AulaVideo({
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
    id: "light",
    title: say`Light`,
    music: false,
    chapters: [],
    theme: { picture: { background: "#F6F1E7", ink: INK } },
  }),
);

/** `make` run as a chapter of the light video runs. */
const inRun = <T>(make: () => T): T => withProjectFonts(video, host, make);

test("a text and a shape that give no colour take the ink of the video", async () => {
  await using run = await videoRun(await nodeEngine());
  const [text, tex, line, square, arrow, brace, dot, num] = inRun(() => {
    const sq = m.Square();
    return [m.Text("ink"), m.MathTex("x^2"), m.Line(), sq, m.Arrow(), m.Brace(sq), m.Dot(), m.DecimalNumber(1.5)];
  });
  for (const mob of [text, tex, brace, dot, num]) expect(mob.getFillColor()).toBe(INK);
  for (const mob of [line, square, arrow]) expect(mob.getStrokeColor()).toBe(INK);
});

test("a colour given on the call wins over the ink", async () => {
  await using run = await videoRun(await nodeEngine());
  const [text, square] = inRun(() => [m.Text("red", { color: m.RED }), m.Square({ color: m.BLUE })]);
  expect(text.getFillColor()).toBe(m.RED);
  expect(square.getStrokeColor()).toBe(m.BLUE);
});

test("outside a run, and after it, the ink is white", async () => {
  await using run = await videoRun(await nodeEngine());
  inRun(() => m.Text("ink"));
  expect(m.Text("plain").getFillColor()).toBe(m.WHITE);
  expect(m.Square().getStrokeColor()).toBe(m.WHITE);
});
