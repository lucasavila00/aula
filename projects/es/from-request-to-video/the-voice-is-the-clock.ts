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
  heading: say`La voz es el reloj`,
  metaphor:
    "la línea de tiempo: barras verdes de habla con marcas blancas de palabra, y barras ámbar de movimiento bajo la línea que empiezan en sus palabras.",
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
      paragraph`el narrador dice cada say, y el comienzo de cada palabra se vuelve un tiempo en el reloj del capítulo.`(
        {
          sources: [NARRATION, METHOD],
        },
      ),
      say`El narrador dice cada say, y su voz es el reloj del capítulo.`,
      show`la columna de tiempo se inclina hasta quedar tendida sobre una línea de tiempo horizontal, y cada ficha say verde azulada se vuelve una barra verde de habla``90%`(
        (s) => {
          s.play(m.FadeIn(stack, { shift: m.DOWN }));
          s.play(m.Rotate(stack, m.PI / 2), m.Create(tl.line));
          s.play(
            ...[bar0, bar1, bar2, bar3].map((bar, i) => m.ReplacementTransform(bodies[i] ?? bar, bar)),
            m.FadeOut(words),
          );
        },
      ),
      say`aula sabe cuándo empieza cada palabra.`,
      show`marcas blancas aparecen a lo largo de las barras verdes, una al comienzo de cada palabra``40%`((s) => {
        s.play(m.LaggedStart(...tl.ticks.map((t) => m.Create(t)), { lagRatio: 0.15 }));
      }),

      paragraph`cada movimiento empieza con su say, una décima de segundo antes de la primera palabra, y una división mueve el comienzo a una palabra posterior.`(
        {
          sources: [RULES, CHAPTERS],
        },
      ),
      say`Cada movimiento empieza con su say, una décima de segundo antes de la primera palabra.`,
      show`barras ámbar de movimiento caen bajo la línea de tiempo, cada una empezando justo a la izquierda de la primera marca de su barra verde``60%`(
        (s) => {
          s.play(m.LaggedStart(...tl.moves.map((b) => m.FadeIn(b, { shift: m.DOWN })), { lagRatio: 0.3 }));
        },
      ),
      say`El agente divide el say en una palabra posterior, y el movimiento empieza ahí.`,
      show`una barra verde se divide en dos en una marca, y su barra ámbar se desliza a la derecha para empezar bajo la pieza nueva``60%`(
        (s) => {
          s.add(splitL, splitR);
          s.remove(bar3);
          s.play(splitL.animate.shift([-0.25, 0]));
          s.play(m.Transform(move3, slid));
        },
      ),

      paragraph`un movimiento más largo que su say hace esperar a la narración, y aula avisa de una espera de un segundo o más.`(
        {
          sources: [RULES, METHOD],
        },
      ),
      say`Un movimiento más largo que su say hace esperar a la narración.`,
      show`una barra ámbar se estira más allá del fin de su barra verde, y la siguiente barra verde se desliza a la derecha, dejando un espacio``60%`(
        (s) => {
          s.play(m.Transform(move1, long), ...later().map((o) => o.animate.shift([WAIT, 0])));
        },
      ),
      say`aula avisa de una espera de un segundo o más, y el agente acorta el movimiento.`,
      show`un punto rojo aparece en el espacio; luego la barra ámbar se encoge, la siguiente barra verde se desliza de vuelta, y el espacio y el punto se van``60%`(
        (s) => {
          s.play(m.FadeIn(dot, { scale: 0.3 }));
          s.play(m.Transform(move1, short), m.FadeOut(dot));
          s.play(...later().map((o) => o.animate.shift([-WAIT, 0])));
        },
      ),

      paragraph`aula dev y aula export ejecutan el mismo narrador, así que la página y el archivo exportado tienen los mismos tiempos.`(
        {
          sources: [SHARE, METHOD],
        },
      ),
      say`aula dev y aula export ejecutan el mismo narrador.`,
      show`la línea de tiempo se encoge hasta la barra de reproducción de un marco de video dentro de la ventana azul de navegador, y el cabezal corre por ella``60%`(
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
      say`Así la página del navegador y el archivo exportado tienen los mismos tiempos.`,
    ];
  },
});
