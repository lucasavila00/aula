// The default card (`m.card`): it shows while the heading is spoken, then it goes, so nothing of it
// is on the stage when the first move starts.
import { expect, test } from "vitest";

import { AulaChapter, m, paragraph, pronounce, say, show } from "../src/index.ts";
import { readChapter, renderChapter, videoRun } from "../src/commands.ts";

import { resolvedVideo, textOf } from "./test-inputs.ts";
import { estimateNarration, LAYER, pageEngine, readScene } from "aula-engine/test";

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
  const project = await resolvedVideo({
    title: "Card",
    theme: {
      picture: {
        card: (s, heading) => {
          s.addFixedInFrameMobjects(m.Dot().toCorner(m.DR));
          m.card(s, heading);
        },
      },
    },
    chapters: [chapter],
  });
  const read = readChapter(project, 1, {}).value;
  if (read == null) throw new Error("the chapter did not read");
  const narration = estimateNarration(tested, project, [textOf(project, 0), read], 1);
  const drawn = renderChapter(project, 1, { narration });
  expect(drawn.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  if (drawn.value?.scene == null) throw new Error("the chapter did not draw");
  expect(new Set(found)).toEqual(new Set([0]));
  const layers = readScene(tested, drawn.value.scene);
  const logo = layers.filter((layer) => (layer.flags & LAYER.FIXED_IN_FRAME) !== 0);
  expect(logo).toHaveLength(1);
  const end = Math.max(...layers.map((layer) => layer.stop));
  expect([logo[0]?.start, logo[0]?.stop]).toEqual([0, end]);
  // The letters of the card are gone 1 second after the last word of the heading.
  const words = narration.cues[0];
  if (words == null) throw new Error("the heading has no cue");
  const gone = words.end / narration.sampleRate + 1;
  const card = layers.filter((layer) => layer.start < 1 && layer !== logo[0]);
  expect(card.length).toBeGreaterThan(20);
  for (const layer of card) expect(layer.stop).toBeLessThan(gone + 0.05);
});

test("a title that is too wide for one line is in two lines, broken as a caption, and a longer one shrinks", async () => {
  await using _run = await videoRun(await pageEngine());
  /** The number of letters and the width of each line of the title on the card of a chapter with the heading `heading`. */
  const linesOf = async (written: ReturnType<typeof say>) => {
    let lines: { letters: number; width: number }[] = [];
    const chapter = AulaChapter({
      id: "one",
      heading: written,
      metaphor: "a sheet",
      ambientMotion: "breathe",
      timeline: () => [paragraph({}, {}), say`Una hoja.`, show`a dot``50%`((s) => s.add(m.Dot()))],
    });
    const card: m.Card = (s, heading) => {
      const picture = m.chapterCard(heading.title, "Capítulo 1", heading.theme, heading.language);
      const title = picture.submobjects[0]?.submobjects ?? [];
      lines = title.map((line) => ({ letters: line.submobjects.length, width: line.width }));
      s.add(picture);
      s.remove(picture);
    };
    const project = await resolvedVideo({ language: "es", theme: { picture: { card } }, chapters: [chapter] });
    const narration = estimateNarration(tested, project, [textOf(project, 0), textOf(project, 1)], 1);
    expect(renderChapter(project, 1, { narration }).diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    return lines;
  };
  const letters = async (heading: ReturnType<typeof say>) => (await linesOf(heading)).map((line) => line.letters);
  expect(await letters(say`La voz es el reloj`)).toEqual([14]);
  // "Una petición", then "se convierte en un video".
  const title = say`Una ${pronounce("petición", { ipa: "petiˈsjon" })} se convierte en un video`;
  expect(await letters(title)).toEqual([11, 20]);
  const long = await linesOf(
    say`Una petición muy larga de una persona se convierte en un video con una voz y muchas imágenes`,
  );
  expect(long).toHaveLength(2);
  expect(Math.max(...long.map((line) => line.width))).toBeCloseTo(9.5);
});
