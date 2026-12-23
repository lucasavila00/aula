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
  heading: say`A voz é o relógio`,
  metaphor:
    "a linha de tempo: barras verdes de fala com marcas brancas de palavra, e barras âmbar de movimento sob a linha, que começam nas suas palavras.",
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
      paragraph`o narrador fala cada say, e o início de cada palavra vira um instante no relógio do capítulo.`({
        sources: [NARRATION, METHOD],
      }),
      say`O narrador fala cada say, e sua voz é o relógio do capítulo.`,
      show`a coluna da linha do tempo tomba e se deita ao longo de uma linha de tempo horizontal, e cada bloco say em verde-azulado vira uma barra verde de fala``90%`(
        (s) => {
          s.play(m.FadeIn(stack, { shift: m.DOWN }));
          s.play(m.Rotate(stack, m.PI / 2), m.Create(tl.line));
          s.play(
            ...[bar0, bar1, bar2, bar3].map((bar, i) => m.ReplacementTransform(bodies[i] ?? bar, bar)),
            m.FadeOut(words),
          );
        },
      ),
      say`O aula sabe quando cada palavra começa.`,
      show`marcas brancas aparecem ao longo das barras verdes, uma no início de cada palavra``40%`((s) => {
        s.play(m.LaggedStart(...tl.ticks.map((t) => m.Create(t)), { lagRatio: 0.15 }));
      }),

      paragraph`cada movimento começa com o seu say, um décimo de segundo antes da primeira palavra, e uma divisão leva o início para uma palavra mais adiante.`(
        {
          sources: [RULES, CHAPTERS],
        },
      ),
      say`Cada movimento começa com o seu say, um décimo de segundo antes da primeira palavra.`,
      show`barras âmbar de movimento descem para baixo da linha de tempo, cada uma começando logo à esquerda da primeira marca da sua barra verde``60%`(
        (s) => {
          s.play(m.LaggedStart(...tl.moves.map((b) => m.FadeIn(b, { shift: m.DOWN })), { lagRatio: 0.3 }));
        },
      ),
      say`Para começar um movimento numa palavra mais adiante, o agente divide o say nessa palavra.`,
      show`uma barra verde se divide em duas numa marca, e sua barra âmbar desliza para a direita e passa a começar sob a nova parte``60%`(
        (s) => {
          s.add(splitL, splitR);
          s.remove(bar3);
          s.play(splitL.animate.shift([-0.25, 0]));
          s.play(m.Transform(move3, slid));
        },
      ),

      paragraph`um movimento mais longo que o seu say faz a narração esperar, e o aula avisa de uma espera de um segundo ou mais.`(
        {
          sources: [RULES, METHOD],
        },
      ),
      say`Um movimento mais longo que o seu say faz a narração esperar.`,
      show`uma barra âmbar se estica além do fim da sua barra verde, e a barra verde seguinte desliza para a direita, deixando um vão``60%`(
        (s) => {
          s.play(m.Transform(move1, long), ...later().map((o) => o.animate.shift([WAIT, 0])));
        },
      ),
      say`O aula avisa de uma espera de um segundo ou mais, e o agente encurta o movimento.`,
      show`um ponto vermelho aparece no vão; depois a barra âmbar encolhe, a barra verde seguinte desliza de volta, e o vão e o ponto somem``60%`(
        (s) => {
          s.play(m.FadeIn(dot, { scale: 0.3 }));
          s.play(m.Transform(move1, short), m.FadeOut(dot));
          s.play(...later().map((o) => o.animate.shift([-WAIT, 0])));
        },
      ),

      paragraph`aula dev e aula export usam o mesmo narrador, então a página e o arquivo exportado têm os mesmos tempos.`(
        {
          sources: [SHARE, METHOD],
        },
      ),
      say`O aula dev e o aula export usam o mesmo narrador.`,
      show`a linha de tempo encolhe até virar a barra de reprodução de um quadro de vídeo dentro da janela azul do navegador, e o cursor corre por ela``60%`(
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
      say`Assim, a página no navegador e o arquivo exportado têm os mesmos tempos.`,
    ];
  },
});
