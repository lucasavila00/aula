import { AulaChapter, m, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "../../../examples/example-kit/index.ts";

const { browser, chapterTimeLine, finding } = kit.request;
const { timelineColumn, segment } = kit.aula;

/** The time line: its height and its ends. */
const Y = 0.5;
/** The green bars of speech, the white tick of each word, and the amber move bar of each say (schematic). */
const SPOKEN: [number, number][] = [
  [-6.0, -3.3],
  [-2.9, 0.1],
  [0.4, 2.4],
  [2.8, 4.6],
];
const TICKS = [-6.0, -5.4, -4.9, -4.3, -3.8, -2.9, -2.2, -1.7, -1.0, -0.4, 0.4, 1.0, 1.6, 2.0, 2.8, 3.3, 3.8, 4.2];
const MOVES: [number, number][] = [
  [-6.1, -4.2],
  [-3.0, -1.2],
  [0.3, 1.4],
  [2.7, 3.7],
];
/** The second say bar splits at the tick 3.3 and its move slides to start under the new piece. */
const SPLIT_AT = 3.3;
const SLID: [number, number] = [3.2, 4.2];
/** A move longer than its say: it ends here, and what follows slides right by `WAIT`. */
const LONG: [number, number] = [-3.0, 1.3];
const WAIT = 1.2;

const CHAPTERS = "../../packages/aula-method/reference/chapters.md";
const METHOD = "../../packages/aula-method/METHOD.md";
const RULES = "../../packages/aula-method/RULES.md";
const NARRATION = "../../packages/aula-method/reference/narration.md";
const SHARE = "../../packages/aula-homepage/docs/share.html";

export default AulaChapter({
  id: "the-voice-is-the-clock",
  heading: say`The voice is the clock`,
  metaphor:
    "the time line: green bars of speech with white word ticks, and amber move bars under the line that start on their words.",
  camera: "drift",
  timeline: () => {
    const tl = chapterTimeLine(-6.3, 6.1, Y, { spoken: SPOKEN, ticks: TICKS, moves: MOVES });
    const column = timelineColumn(["say", "say", "say", "say"], { top: [0, 0.65 + 1.02] });
    const bodies = column.tiles.map((t) => t.body);
    const words = m.VGroup(...column.tiles.map((t) => t.words ?? m.VGroup()));
    const stack = m.VGroup(...bodies, words);
    const [bar0, bar1, bar2, bar3] = tl.bars;
    const [move0, move1, move2, move3] = tl.moves;
    const splitL = segment(SPOKEN[3]?.[0] ?? 0, SPLIT_AT, Y, 0.32);
    const splitR = segment(SPLIT_AT, SPOKEN[3]?.[1] ?? 0, Y, 0.32);
    const slid = chapterTimeLine(0, 1, Y, { moves: [SLID] }).moves[0];
    const long = chapterTimeLine(0, 1, Y, { moves: [LONG] }).moves[0];
    const short = chapterTimeLine(0, 1, Y, { moves: [MOVES[1] ?? LONG] }).moves[0];
    const tickMarks = tl.ticks;
    const dot = finding([0.85, Y + 0.16]);
    const web = browser([0, 0.2], 6.6);
    if (
      bar0 == null ||
      bar1 == null ||
      bar2 == null ||
      bar3 == null ||
      move0 == null ||
      move1 == null ||
      move2 == null ||
      move3 == null ||
      slid == null ||
      long == null ||
      short == null
    ) {
      throw new Error("the time line has four bars and four moves");
    }
    /** What follows the long move: the next bars, their ticks and their moves. */
    const later = (): m.Mobject[] => [bar2, splitL, splitR, move2, move3, ...tickMarks.slice(10)];
    const whole = (): m.Mobject => m.VGroup(tl.line, bar0, bar1, bar2, splitL, splitR, ...tl.ticks, ...tl.moves);

    return [
      paragraph`the narrator speaks each say, and the start of each word becomes a time on the clock of the chapter.`({
        sources: [NARRATION, METHOD],
      }),
      say`The narrator speaks every say, and its voice is the clock of the chapter.`,
      show`the timeline column tips over to lie flat along a horizontal time line, and each teal say tile turns into a green speech bar``90%`(
        (s) => {
          s.play(m.FadeIn(stack, { shift: m.DOWN }));
          s.play(m.Rotate(stack, m.PI / 2), m.Create(tl.line));
          s.play(
            ...[bar0, bar1, bar2, bar3].map((bar, i) => m.ReplacementTransform(bodies[i] ?? bar, bar)),
            m.FadeOut(words),
          );
        },
      ),
      say`aula knows when each word starts.`,
      show`white ticks appear along the green bars, one at the start of each word``40%`((s) => {
        s.play(m.LaggedStart(...tl.ticks.map((t) => m.Create(t)), { lagRatio: 0.15 }));
      }),

      paragraph`each move starts with its say, a tenth of a second before the first word, and a split moves the start to a later word.`(
        {
          sources: [RULES, CHAPTERS],
        },
      ),
      say`Each move starts with its say, a tenth of a second before the first word.`,
      show`amber move bars drop in under the time line, each starting just left of the first tick of its green bar``60%`(
        (s) => {
          s.play(m.LaggedStart(...tl.moves.map((b) => m.FadeIn(b, { shift: m.DOWN })), { lagRatio: 0.3 }));
        },
      ),
      say`To start a move on a later word, the agent splits the say at that word.`,
      show`one green bar splits in two at a tick, and its amber bar slides right to start under the new piece``60%`(
        (s) => {
          s.add(splitL, splitR);
          s.remove(bar3);
          s.play(splitL.animate.shift([-0.25, 0]));
          s.play(m.Transform(move3, slid));
        },
      ),

      paragraph`a move longer than its say makes the narration wait, and aula warns about a wait of one second or more.`(
        {
          sources: [RULES, METHOD],
        },
      ),
      say`A move longer than its say makes the narration wait.`,
      show`one amber bar stretches past the end of its green bar, and the next green bar slides right, leaving a gap``60%`(
        (s) => {
          s.play(m.Transform(move1, long), ...later().map((o) => o.animate.shift([WAIT, 0])));
        },
      ),
      say`aula warns at a wait of one second or more, and the agent shortens the move.`,
      show`a red dot appears in the gap; then the amber bar shrinks, the next green bar slides back, and the gap and the dot leave``60%`(
        (s) => {
          s.play(m.FadeIn(dot, { scale: 0.3 }));
          s.play(m.Transform(move1, short), m.FadeOut(dot));
          s.play(...later().map((o) => o.animate.shift([-WAIT, 0])));
        },
      ),

      paragraph`aula dev and aula export run the same narrator, so the page and the exported file have the same times.`(
        {
          sources: [SHARE, METHOD],
        },
      ),
      say`aula dev and aula export run the same narrator.`,
      show`the time line shrinks into the play bar of a video frame inside the blue browser window, and the playhead runs along it``60%`(
        (s) => {
          const parts = web.group.submobjects;
          s.play(
            m.FadeIn(web.window),
            whole().animate.scale(0.45).moveTo([web.bar.getCenter()[0], web.bar.getCenter()[1]]),
          );
          s.play(m.FadeIn(m.VGroup(...parts.slice(1))));
          s.play(web.progress(1), m.Create(web.played), { runTime: 2 });
        },
      ),
      say`So the page in the browser and the exported file have the same times.`,
    ];
  },
});
