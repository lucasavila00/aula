import { AulaChapter, m, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { chapterFile, codePanel, forward } from "example-kit/chapter-video";
import { GREY, comeOut, earth, goAround, goInto, laptop, moon, robot, sentence } from "example-kit/request-video";

import { EXAMPLE } from "./example.ts";

const CH = "../../packages/aula-method/reference/chapters.md";
const METHOD = "../../packages/aula-method/METHOD.md";
const MOON = "notes/from-request-to-video/nasa-moon-phases.md";
const ENGINE = "../../packages/aula/src/engine.ts";

/** The lines of the example chapter. They run as they are. */
const CODE = [
  "say`The Moon goes around the Earth.`,",
  "show`the Moon moves``50%`((s) => {",
  "  s.play(",
  "    m.MoveAlongPath(moon, orbit),",
  "  );",
  "}),",
].join("\n");

export default AulaChapter({
  id: "a-chapter-is-one-file",
  heading: say`A chapter is one file`,
  metaphor: "the chapter file: a sheet with rows of words and tiles of code, read from top to bottom.",
  ambientMotion: "breathe",
  timeline: () => {
    const file = chapterFile(4.2).moveTo([0, 0.5]);
    const agent = robot(2.4).moveTo([-4.6, 0.4]);
    const computer = laptop(5.2).moveTo([2.7, 0.6]);
    const screen = computer.screen;
    // The Moon of the laptop comes out of the file first.
    const theMoon = screen.moon;
    const onScreen = theMoon.getCenter();
    screen.picture.remove(theMoon);
    theMoon.scale(1.9).moveTo([3.4, 0.6]).setZIndex(2);
    const line = sentence(EXAMPLE.text, 40).moveTo([2.2, 1.3]);
    const dashes = file.says[0].copy();
    const tile = file.shows[0].copy();
    const lines = codePanel(CODE, 28).moveTo([0.05, 0.9]);
    // The line with MoveAlongPath, and what it does: the Moon goes around a small Earth.
    const call = lines.codeLines.submobjects[3] ?? lines;
    const around: m.Point = [5.9, call.getCenter()[1]];
    const orbit = m.Circle({ radius: 0.68 }).moveTo(around).setStroke(GREY, { width: 3 });
    const middle = earth(0.6).moveTo(around);
    const small = moon(0.44).moveTo([around[0] - 0.68, around[1]]);

    return [
      paragraph`one text file is one chapter of a video.`({ sources: [CH, METHOD] }),
      say`aula makes narrated videos from text files.`,
      show`the chapter file fades in at the centre, with its rows of words and its code tiles``60%`((s) => {
        s.play(m.FadeIn(file));
      }),
      say`An AI agent wrote this one, a chapter about the Moon.`,
      show`the robot comes in at the left, next to the file; a finished Moon comes out of the file to the right``60%`(
        (s) => {
          s.play(m.FadeIn(agent), { runTime: 0.7 });
          s.play(comeOut(theMoon, file), { runTime: 1 });
        },
      ),
      say`We follow it from its first line to the screen.`,
      show`the robot fades out and the file goes to the left; the Moon goes to the right and becomes the Moon on the screen of a laptop, where it goes a part of its way around the Earth``80%`(
        (s) => {
          s.play(m.FadeOut(agent), { runTime: 0.5 });
          s.play(
            file.animate.moveTo([-4.4, 0.5]),
            theMoon.animate.scale(1 / 1.9).moveTo(onScreen),
            m.FadeIn(computer),
            { runTime: 1 },
          );
          s.play(goAround(screen, 0.9, 2.2), { runTime: 1.4 });
        },
      ),

      paragraph`a chapter has words for the narrator.`({ sources: [CH, MOON] }),
      say`The file has words, and the narrator says them.`,
      show`the laptop fades out; the file grows, and its three rows of teal words come forward, one after the other``60%`(
        (s) => {
          s.play(m.FadeOut(computer), m.FadeOut(theMoon), { runTime: 0.6 });
          s.play(file.animate.scale(1.12), { runTime: 0.6 });
          s.play(m.LaggedStart(...file.says.map((row) => forward(row)), { lagRatio: 0.6 }), {
            runTime: 1.4,
          });
        },
      ),
      say`One line says that the Moon goes around the Earth.`,
      show`the first row of dashes comes out of the file to the right and becomes one readable sentence: The Moon goes around the Earth.``50%`(
        (s) => {
          dashes.moveTo(file.says[0].getCenter());
          s.play(dashes.animate.scale(2).moveTo([2.2, 1.3]), { runTime: 1 });
          s.play(m.FadeOut(dashes), m.FadeIn(line), { runTime: 0.6 });
        },
      ),

      paragraph`a chapter has code that draws, below the words that it belongs to, and the file is in the order of time.`(
        { sources: [CH, ENGINE] },
      ),
      say`Below the words is code,`,
      show`the code tile below that row comes out of the file and stops below the sentence``80%`((s) => {
        tile.moveTo(file.shows[0].getCenter());
        s.play(tile.animate.scale(2.4).moveTo([-1.4, 0.2]));
      }),
      say`a list of instructions for the computer.`,
      show`the sentence and the tile become the code panel with the real lines of the file``60%`((s) => {
        s.play(m.FadeOut(line), goInto(tile, lines.getCenter()), file.animate.scale(0.5).moveTo([-5.8, 0.9]), {
          runTime: 0.7,
        });
        s.play(m.FadeIn(lines), { runTime: 0.6 });
      }),
      say`This instruction moves the Moon along its path.`,
      show`the light comes on the line with MoveAlongPath; a small Moon comes out at the right edge of the panel, beside this line, and goes slowly halfway around a small Earth, in the light too``100%`(
        (s) => {
          s.play(
            m.FadeIn(orbit),
            m.FadeIn(middle),
            comeOut(small, [lines.right(), around[1]]),
            s.camera.autoLight([call, orbit, middle, small]),
            { runTime: 0.7 },
          );
          s.play(goAround({ moon: small, orbit }, m.PI, m.PI), { runTime: 2.4 });
        },
      ),
      say`The order in the file is the order in the video.`,
      show`the light goes back; the code panel and the Moon go back into the file, and the Earth fades out; its rows and tiles leave it one after the other, from top to bottom, and stand in one line from left to right``90%`(
        (s) => {
          s.play(m.Restore(s.camera.light), { runTime: 0.4 });
          s.play(goInto(lines, file), goInto(small, file), m.FadeOut(orbit), m.FadeOut(middle), { runTime: 0.6 });
          s.play(file.animate.moveTo([-5.2, 1.2]), { runTime: 0.4 });
          const items = file.says.flatMap((row, i) => [row, file.shows[i]]).filter((item) => item != null);
          const widths = [1.9, 0.7, 1.9, 0.7, 1.9, 0.7];
          let x = -3.1;
          s.play(
            m.LaggedStart(
              ...items.map((item, i) => {
                const width = widths[i] ?? 1;
                const copy = item.copy();
                const target: m.Point = [x + width / 2, 0.4];
                x += width + 0.3;
                return copy.animate.scaleToFitWidth(width).moveTo(target);
              }),
              { lagRatio: 0.6 },
            ),
            { runTime: 2.6 },
          );
        },
      ),
    ];
  },
});
