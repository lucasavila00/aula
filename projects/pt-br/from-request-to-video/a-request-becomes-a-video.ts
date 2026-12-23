import { m, AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "../../../examples/example-kit/index.ts";

import { NAMES } from "./names.ts";

const { agent, browser, chain, finding, person, request } = kit.request;
const { arrow } = kit.aula;

const README = "../../README.md";
const START = "../../packages/aula-homepage/docs/index.html";
const METHOD = "../../packages/aula-method/METHOD.md";
const SKILL = "../../packages/aula-method/skills/aula-video/SKILL.md";

export default AulaChapter({
  id: "a-request-becomes-a-video",
  heading: say`Um pedido vira um vídeo`,
  metaphor:
    "a cadeia: uma pessoa à esquerda, uma janela de navegador à direita e, entre elas, quatro blocos de peças em fileira, cada um feito a partir do anterior e segurado por uma verificação.",
  camera: "push-in",
  timeline: () => {
    const Y = 0.65;
    const who = person([-6.2, Y]);
    const helper = agent([-2, Y]);
    const words = request([-4.9, Y]);
    const screen = browser([5.7, Y], 2.1);
    /** The left edge of the browser window, where the arrows end. */
    const SCREEN_X = 4.65;
    const c = chain({ names: NAMES, center: [-0.35, Y], scale: 0.66, lifted: 4, named: true });
    const [t0, t1, t2, t3] = c.tiles;
    if (t0 == null || t1 == null || t2 == null || t3 == null) throw new Error("four tiles");
    const toScreen = arrow([-1.5, Y], [SCREEN_X, Y], kit.aula.GREY);
    const fromCheck = arrow([(c.checks[3]?.bar.getCenter()[0] ?? 0) + 0.12, Y], [SCREEN_X, Y], kit.aula.GREY);
    const dot = finding([c.checks[1]?.bar.getCenter()[0] ?? 0, Y + 0.385]);
    // The checks start lifted and hidden: each is added and dropped by a move.
    for (const k of c.checks) k.bar.setOpacity(0);
    const helperX = -5.2;
    return [
      paragraph`uma pessoa pede um vídeo a um agente de programação em palavras simples, e assiste ao resultado num navegador.`(
        {
          sources: [README, START],
        },
      ),
      say`Uma pessoa pede um vídeo a um agente de programação, em palavras simples.`,
      show`a figura branca da pessoa aparece à esquerda e a figura branca do agente, no centro; uma linha curta de palavras em verde-azulado vai da pessoa ao agente``40%`(
        (s) => {
          s.play(m.FadeIn(who.group), m.FadeIn(helper.group));
          s.add(words);
          s.play(words.animate.shift([1.6, 0]));
          s.play(m.FadeOut(words));
        },
      ),
      say`O agente faz o vídeo com o aula, e a pessoa assiste no navegador.`,
      show`uma janela azul de navegador com um quadro de vídeo vazio aparece à direita, e uma seta cinza cresce do agente até ela``60%`(
        (s) => {
          s.play(m.FadeIn(screen.group));
          s.play(m.GrowArrow(toScreen));
        },
      ),

      paragraph`entre o pedido e a tela, o agente faz quatro peças em cadeia, cada uma a partir da anterior.`({
        sources: [METHOD, SKILL],
      }),
      say`Este vídeo acompanha o trabalho entre o pedido e a tela.`,
      show`a seta cinza encolhe de volta para o agente, e o agente se move para a esquerda, e o vão entre ele e o navegador aumenta``70%`(
        (s) => {
          s.play(
            m.Transform(toScreen, arrow([-1.5, Y], [-1.3, Y], kit.aula.GREY), { runTime: 2.5, rateFunc: m.linear }),
          );
          s.play(m.FadeOut(toScreen, { runTime: 0.05 }));
          s.play(helper.group.animate.shift([helperX + 2, 0]), { runTime: 0.8 });
        },
      ),
      say`Nesse caminho, o agente faz quatro peças em cadeia:`,
      say`as fontes, o roteiro, o storyboard e a animação.`,
      show`quatro blocos de contorno crescem a partir do agente e deslizam para a direita, formando uma fileira no vão, cada um com seu nome embaixo quando é falado, ligados por setas cinza``100%`(
        (s) => {
          // Each tile slides out of the agent in a lane over the row, then drops into place,
          // so it never crosses a tile or a name that is already there. Its name and arrow come when it stops.
          const lane = 1.1;
          const from: m.Point = [helperX, Y + lane];
          for (const t of c.tiles) t.group.shift([0, lane]);
          c.tiles.forEach((t, i) => {
            const arrowIn = c.arrows[i - 1];
            s.play(m.FadeIn(t.group, { targetPosition: from, scale: 0.1, runTime: 0.3 }));
            s.play(
              t.group.animate.shift([0, -lane]),
              m.FadeIn(t.name, { rateFunc: m.smooth }),
              ...(arrowIn == null ? [] : [m.GrowArrow(arrowIn)]),
              { runTime: 0.4 },
            );
          });
        },
      ),
      say`O agente faz cada uma a partir da anterior.`,
      show`os blocos se preenchem um de cada vez, da esquerda para a direita, e cada preenchimento começa quando o bloco anterior está cheio``60%`(
        (s) => {
          for (const t of c.tiles) s.play(...t.fill());
        },
      ),

      paragraph`cada peça passa por uma verificação antes de a próxima ser construída sobre ela, e um problema volta à peça que o contém.`(
        {
          sources: [METHOD, START],
        },
      ),
      say`Cada peça passa por uma verificação antes de o agente construir sobre ela.`,
      show`uma barra cinza de verificação desce depois de cada bloco: atravessando cada uma das três setas, e uma na ponta direita do bloco Animação; os quatro blocos voltam a ser contornos e se preenchem de novo a partir da esquerda, e cada barra de verificação sobe quando seu bloco se enche``100%`(
        (s) => {
          for (const k of c.checks) s.add(k.bar);
          s.play(m.LaggedStart(...c.checks.map((k) => k.drop()), { lagRatio: 0.3 }));
          s.play(...c.tiles.flatMap((t) => t.empty()));
          c.tiles.forEach((t, i) => {
            const k = c.checks[i];
            s.play(...t.fill(), ...(k == null ? [] : [k.lift()]));
          });
        },
      ),
      say`Um problema volta à peça que o contém, e ali o agente o corrige.`,
      show`um ponto vermelho aparece na barra de verificação depois do bloco Roteiro e rola de volta para dentro dele; o bloco volta a ser contorno, se preenche de novo, e a barra sobe``60%`(
        (s) => {
          const k = c.checks[1];
          if (k == null) throw new Error("check");
          s.add(dot);
          s.play(k.drop(), m.FadeIn(dot, { scale: 0.1 }));
          s.play(dot.animate.moveTo(t1.center));
          s.play(m.FadeOut(dot), ...t1.empty());
          s.play(...t1.fill(), k.lift());
        },
      ),
      say`O vídeo só chega à pessoa depois da última verificação.`,
      show`uma seta cinza cresce da última barra de verificação até o navegador, e a barra de reprodução do quadro de vídeo se enche``50%`(
        (s) => {
          s.play(m.GrowArrow(fromCheck));
          s.play(m.Create(screen.played, { rateFunc: m.linear }), screen.progress(1));
        },
      ),
    ];
  },
});
