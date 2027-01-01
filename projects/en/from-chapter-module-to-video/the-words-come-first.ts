import { AulaChapter, m, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { chapterFile, reader } from "example-kit/chapter-video";
import { comeOut, mark, panel, person, speaker, words } from "example-kit/request-video";

const CH = "../../packages/aula-method/reference/chapters.md";
const METHOD = "../../packages/aula-method/METHOD.md";
const CLI = "../../packages/aula-method/reference/cli.md";

export default AulaChapter({
  id: "the-words-come-first",
  heading: say`The words come first`,
  metaphor: "the chapter file with dim code tiles: a white frame reads only the rows of words.",
  ambientMotion: "breathe",
  timeline: () => {
    const file = chapterFile(4.8).moveTo([0, 0.5]);
    const frame = reader(2.9, 0.44).moveTo([-5.3, file.says[0].getCenter()[1]]);
    const ys = [2, 0.6, -0.8];
    const rows = ys.map((y) => words(3.4, 0.22).moveTo([0.1, y]));
    const better = words(3.4, 0.22).rotate(m.PI).moveTo([0.1, 0.6]);
    const old = file.says[1] ?? file;
    const inFile = old.copy().rotate(m.PI);
    const listener = person(2.6).moveTo([5.4, 0.5]);
    const sound = speaker(1.1).moveTo([3.3, 0.5]);
    const cross = mark(false, 0.6).moveTo([2.4, 0.6]);
    const tick = mark(true, 0.6).moveTo([2.4, 0.6]);
    const panels = ys.map((y, i) => panel(2.2, "finished", 0.9 + i * 1.3).moveTo([4.2, y]));
    const later = mark(false, 0.6).moveTo([5.8, 0.6]);
    const done = mark(true, 0.6).moveTo([5.8, 0.6]);
    const newPicture = panel(2.2, "finished", 5.4).moveTo([4.2, 0.6]);

    return [
      paragraph`aula reads the words and runs no move.`({ sources: [CLI, CH] }),
      say`aula can read the words in this file before the code draws anything.`,
      show`the chapter file fades in at the centre with bright code tiles; the three tiles become dim``50%`((s) => {
        s.play(m.FadeIn(file), { runTime: 0.7 });
        s.play(...file.shows.map((tile) => tile.animate.setOpacity(0.25)), { runTime: 0.7 });
      }),
      say`It goes from one line of words to the next, and skips the code that draws.`,
      show`a white frame comes in from the left around the first row of words, jumps over the dim tile to the second row, and then to the third``100%`(
        (s) => {
          const [first, second, third] = file.says.map((row) => row.getCenter());
          s.play(m.FadeIn(frame), { runTime: 0.3 });
          s.play(frame.animate.moveTo(first), { runTime: 0.8 });
          s.play(m.Wait(0.4));
          s.play(frame.animate.moveTo(second), { runTime: 0.5 });
          s.play(m.Wait(0.4));
          s.play(frame.animate.moveTo(third), { runTime: 0.5 });
          s.play(m.Wait(0.4));
        },
      ),

      paragraph`the script can be complete, and a person can hear it, before a picture moves.`({
        sources: [METHOD, CLI],
      }),
      say`So the script can be complete before any picture moves.`,
      show`the white frame fades out; the three rows of words come out of the file to the right and stand one below the other``60%`(
        (s) => {
          s.play(m.FadeOut(frame), { runTime: 0.4 });
          s.play(file.animate.moveTo([-4.6, 0.5]), { runTime: 0.7 });
          s.play(m.LaggedStart(...rows.map((row, i) => comeOut(row, file.says[i] ?? file)), { lagRatio: 0.3 }), {
            runTime: 1.2,
          });
        },
      ),
      say`A person can already read it, and listen to it.`,
      show`the person comes in at the right edge; a speaker comes out of the rows and stops next to the person``50%`(
        (s) => {
          s.play(m.FadeIn(listener), { runTime: 0.7 });
          s.play(comeOut(sound, rows[1] ?? file), { runTime: 0.9 });
        },
      ),

      paragraph`a mistake in the text is cheap before the pictures exist.`({ sources: [METHOD] }),
      say`A wrong sentence is easy to correct now, because only its words change.`,
      show`the speaker fades out; a red cross comes up at the right of the second row, the second row in the file changes, a new row comes out of it and takes the place of the wrong one, and the cross becomes a white tick``80%`(
        (s) => {
          s.play(m.FadeOut(sound), { runTime: 0.4 });
          s.play(m.GrowFromCenter(cross), { runTime: 0.5 });
          s.play(m.Wait(0.4));
          inFile.moveTo(old.getCenter());
          s.play(m.FadeOut(old), m.FadeIn(inFile), { runTime: 0.4 });
          s.play(m.FadeOut(rows[1] ?? file, { shift: [0, -0.5] }), comeOut(better, inFile), { runTime: 0.9 });
          s.play(m.FadeOut(cross), m.FadeIn(tick), { runTime: 0.5 });
        },
      ),
      say`Later, its picture may have to change too.`,
      show`the person fades out; the three code tiles become bright, and a finished panel comes out of each row to its right; a red cross comes up beside the second panel, a new panel with the Moon at another place comes out of its code tile and takes its place, and the cross becomes a white tick``100%`(
        (s) => {
          s.play(m.FadeOut(listener), m.FadeOut(tick), { runTime: 0.4 });
          s.play(
            ...file.shows.map((tile) => tile.animate.setOpacity(1)),
            ...panels.map((picture, i) => comeOut(picture, i === 1 ? better : (rows[i] ?? file))),
            {
              runTime: 0.8,
            },
          );
          s.play(m.GrowFromCenter(later), { runTime: 0.4 });
          s.play(m.Wait(0.3));
          s.play(m.FadeOut(panels[1] ?? file, { shift: [0, -0.4] }), comeOut(newPicture, file.shows[1] ?? file), {
            runTime: 0.9,
          });
          s.play(m.FadeOut(later), m.FadeIn(done), { runTime: 0.4 });
        },
      ),
    ];
  },
});
