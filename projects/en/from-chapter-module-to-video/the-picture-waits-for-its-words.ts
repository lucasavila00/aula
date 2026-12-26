import { AulaChapter, m, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { moveTime, silence, speech } from "example-kit/chapter-video";
import { GREY, INK, code, comeOut, goAround, panel, time } from "example-kit/request-video";

import { EXAMPLE, NEXT_STARTS } from "./example.ts";

const CH = "../../packages/aula-method/reference/chapters.md";
const NARR = "../../packages/aula-method/reference/narration.md";

export default AulaChapter({
  id: "the-picture-waits-for-its-words",
  heading: say`The picture waits for its words`,
  metaphor: "two rows with one time: the bars of the voice, and above them the amber bar of the picture that moves.",
  ambientMotion: "drift",
  timeline: () => {
    const y = -1.05;
    const above = -0.25;
    // The sentence, and the silence and the next sentence of the last paragraph.
    const left = -6.2;
    const right = -1;
    const middle = (left + right) / 2;
    const complete = 1.6;
    const start = 0.9;
    const linear = { rateFunc: m.linear };
    const picture = panel(4.4, "finished", start).moveTo([0.6, 1.75]);
    const tile = code(1).moveTo([-3, 1.75]);
    const said = speech(right - left, 0.8, EXAMPLE.starts);
    said.shift([middle, y - said.voice.getCenter()[1]]);
    const line = time(1.15).moveTo([left, y]);
    const moves = moveTime(middle - left, 0.01).moves.moveTo([(left + middle) / 2, above]);
    const longer = moveTime(complete - left, 0.01).moves.moveTo([(left + complete) / 2, above]);
    const drop = m.Line([middle, above - 0.15], [middle, y - 0.45]).setStroke(INK, { width: 3 });
    const stays = m.Line([middle + 0.05, above], [right, above]).setStroke(GREY, { width: 6 });
    const rest = said.voice.submobjects.filter((bar) => bar.getCenter()[0] > middle);
    const quiet = silence(complete - right - 0.3).moveTo([(right + complete) / 2, y]);
    const next = speech(4.6, 0.8, NEXT_STARTS);
    next.shift([complete + 2.3, y - next.voice.getCenter()[1]]);

    return [
      paragraph`a move starts at the first word of its sentence.`({ sources: [CH] }),
      say`Each word has a time now, so the code can run.`,
      show`the bars with their white ticks fade in below the centre, and a finished panel fades in above them with a bright code tile at its side``60%`(
        (s) => {
          s.play(m.FadeIn(picture), m.FadeIn(tile), m.FadeIn(said));
        },
      ),
      say`The Moon starts to move with the first word of its sentence.`,
      show`a white line runs over the bars from left to right; at the first tick, the Moon starts to go around the Earth, and it stops at the middle of the bars``100%`(
        (s) => {
          s.play(m.FadeIn(line), { runTime: 0.4 });
          s.play(line.animate(linear).moveTo([middle, y]), goAround(picture, start, m.PI, linear), { runTime: 2.2 });
        },
      ),

      paragraph`a move takes its share of the sentence, and then the picture stays.`({ sources: [CH] }),
      say`The amber bar shows how long it moves.`,
      show`the white line fades out; an amber bar comes out of the code tile and lies above the first half of the green bars``50%`(
        (s) => {
          s.play(m.FadeOut(line), { runTime: 0.4 });
          s.play(comeOut(moves, tile), { runTime: 1 });
        },
      ),
      say`The file says that it moves for half of the sentence.`,
      show`a thin white line goes down from the end of the amber bar to the middle of the green bars, and the second half of the green bars becomes dim``60%`(
        (s) => {
          s.play(m.Create(drop), { runTime: 0.7 });
          s.play(...rest.map((bar) => bar.animate.setOpacity(0.25)), { runTime: 0.7 });
        },
      ),
      say`After that, the picture stays, and the voice goes on.`,
      show`the green bars become bright again; a thin grey line grows from the end of the amber bar to the end of the green bars, while the white line runs over the second half and the Moon stands still``100%`(
        (s) => {
          s.play(m.FadeOut(drop), ...rest.map((bar) => bar.animate.setOpacity(1)), m.FadeIn(line), { runTime: 0.5 });
          s.play(line.animate(linear).moveTo([right, y]), m.Create(stays, linear), { runTime: 2 });
        },
      ),

      paragraph`a move that is longer than its sentence makes the voice wait.`({ sources: [CH, NARR] }),
      say`Some movements need more time than their words.`,
      show`the white line and the grey line fade out; the amber bar grows to the right, past the end of the green bars; the bars of the next sentence stand to the right of it``60%`(
        (s) => {
          s.play(m.FadeOut(line), m.FadeOut(stays), { runTime: 0.5 });
          s.play(m.Transform(moves, longer), { runTime: 1 });
          s.play(m.FadeIn(next, { shift: [-0.6, 0] }), { runTime: 0.7 });
        },
      ),
      say`The voice then waits in silence until the picture is complete.`,
      show`a dashed green line fills the space below the end of the amber bar; the white line runs over the bars and then along it, while the Moon goes all the way around the Earth``100%`(
        (s) => {
          line.moveTo([left, y]);
          s.play(m.FadeIn(line), m.FadeIn(quiet), { runTime: 0.4 });
          s.play(line.animate(linear).moveTo([complete, y]), goAround(picture, start + m.PI, m.TAU, linear), {
            runTime: 3,
          });
        },
      ),
      say`Only then does the next sentence start.`,
      show`the white line runs into the bars of the next sentence, and the Moon stands still``80%`((s) => {
        s.play(line.animate(linear).moveTo([complete + 4.6, y]));
      }),
    ];
  },
});
