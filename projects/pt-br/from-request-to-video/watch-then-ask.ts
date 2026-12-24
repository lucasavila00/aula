import { AulaChapter, m, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "example-kit";

import { NAMES } from "./names.ts";

const { agent, browser, chain, chapterTimeLine, person, request } = kit.request;
const { GREY, TEXT } = kit.aula;

const SITE = "../../packages/aula-method/reference/site.md";
const SHARE = "../../packages/aula-homepage/docs/share.html";
const START = "../../packages/aula-homepage/docs/index.html";
const METHOD = "../../packages/aula-method/METHOD.md";
const SKILL = "../../packages/aula-method/skills/aula-video/SKILL.md";
const NARRATION = "../../packages/aula-method/reference/narration.md";

/** The lane under the chain, above the browser, where the agent and the request travel. */
const LANE_Y = 1.02;
/** The height of the chain at the top: its lifted checks stay under the docked heading. */
const TOP_Y = 1.9;
/** The height of the person and the agent. */
const ACTORS_Y = -0.5;
const PERSON_X = -6.0;
const AGENT_X = -3.9;
/** The height of the request while it rests between the person and the agent. */
const REQUEST_Y = 0.2;
/** The x of the end of the chain, where the file starts. */
const END_X = 5.4;

export default AulaChapter({
  id: "watch-then-ask",
  heading: say`Assistir, depois pedir`,
  metaphor:
    "a cadeia de quatro blocos no alto e a janela do navegador abaixo dela: um pedido de mudança volta pela cadeia até o bloco que ele rejeita, e os blocos seguintes se preenchem de novo.",
  camera: "breathe",
  timeline: () => {
    const top = chain({ names: NAMES, center: [0, TOP_Y], scale: 0.65, made: 4, lifted: 4 });
    const [, , storyboard, animation] = top.tiles;
    const [, , check2, check3] = top.checks;
    if (storyboard == null || animation == null || check2 == null || check3 == null) throw new Error("four tiles");
    const user = person([PERSON_X, ACTORS_Y], 1.2);
    const helper = agent([AGENT_X, ACTORS_Y], 0.6);
    const link = m.Line([AGENT_X - 0.55, ACTORS_Y], [AGENT_X - 0.95, ACTORS_Y]).setStroke(GREY, { width: 5 });
    const win = browser([1.2, -0.65], 3.2);
    const [wx0, wy] = win.bar.getStart();
    const [wx1] = win.bar.getEnd();
    /** The play bar from fraction `a` to fraction `b`, in a color. */
    const part = (a: number, b: number, color: m.Color): m.Mobject =>
      m.Line([wx0 + a * (wx1 - wx0), wy], [wx0 + b * (wx1 - wx0), wy]).setStroke(color, { width: 4 });
    const watched = part(0, 0.4, kit.aula.INK);
    const through = part(0, 0.85, kit.aula.INK);
    const rest = part(0.85, 1, kit.aula.INK);
    /** The new section: a short teal line at the Animation tile, then a thick section of the play bar. */
    const newSection = part(0.5, 0.8, TEXT).setStroke(TEXT, { width: 14 });
    const rebuilt = m
      .Line([animation.center[0] - 0.35, TOP_Y], [animation.center[0] + 0.35, TOP_Y])
      .setStroke(TEXT, { width: 8 });
    const words = request([-5.1, REQUEST_Y], 0.8);
    const file = m
      .RoundedRectangle({ width: 0.45, height: 0.58, cornerRadius: 0.06 })
      .setStroke(GREY, { width: 3 })
      .setFill(GREY, { opacity: 0.3 })
      .moveTo([END_X, TOP_Y]);
    // The recap: the chain on the left half, the time line on the right half.
    const left = chain({ names: NAMES, center: [-2.75, 0.9], scale: 0.65 });
    const clock = chapterTimeLine(2.4, 6.4, 0.9, {
      spoken: [
        [2.5, 4.2],
        [4.5, 6.2],
      ],
      ticks: [2.5, 3.0, 3.5, 3.9, 4.5, 5.0, 5.5, 5.9],
      moves: [
        [2.4, 3.2],
        [4.4, 5.2],
      ],
    });
    const request2 = request([-5.1, REQUEST_Y], 0.8);

    return [
      paragraph`quando tudo passa nas verificações, o agente monta um site com o aula build, e a pessoa assiste e pede mudanças em palavras simples.`(
        {
          sources: [METHOD],
        },
      ),
      say`Quando tudo passa nas verificações, o agente monta um site com o aula build e dá o link à pessoa.`,
      show`a cadeia fica no alto com todas as barras de verificação levantadas; a figura da pessoa à esquerda e o agente ao lado dela; o agente entrega à pessoa uma linha cinza curta, o link``40%`(
        (s) => {
          s.play(m.FadeIn(top.group, ...top.checks.map((k) => k.bar), user.group, helper.group));
          s.add(link);
          s.play(helper.group.animate.shift([-0.9, 0]), link.animate.shift([-0.9, 0]), { rateFunc: m.linear });
          s.play(helper.group.animate.shift([0.9, 0]), { rateFunc: m.linear });
        },
      ),
      say`A pessoa assiste ao vídeo ali e pede mudanças em palavras simples.`,
      show`a janela azul do navegador cresce no centro e seu cursor corre; depois uma linha de palavras em verde-azulado vai da pessoa ao agente``60%`(
        (s) => {
          s.play(m.FadeOut(link));
          s.play(m.GrowFromCenter(win.group, { runTime: 0.5 }));
          s.add(words);
          s.play(
            win.progress(0.4),
            m.Create(watched, { rateFunc: m.linear }),
            words.animate.moveTo([AGENT_X, REQUEST_Y]),
            { rateFunc: m.linear, runTime: 3 },
          );
        },
      ),

      paragraph`uma mudança volta para a última peça errada, e o agente refaz essa peça e as seguintes.`({
        sources: [SKILL, METHOD],
      }),
      say`Um pedido de mudança volta para a última peça errada.`,
      show`a linha de palavras em verde-azulado sai do agente e corre pela cadeia a partir da direita, e para no bloco Storyboard``60%`(
        (s) => {
          const path: m.Point[] = [[AGENT_X, LANE_Y], [END_X, LANE_Y], [END_X, TOP_Y], storyboard.center];
          for (const p of path) s.play(words.animate.moveTo(p), { rateFunc: m.linear });
          s.play(m.FadeOut(words));
        },
      ),
      say`Para imagens novas, o agente mantém o roteiro e refaz o storyboard e a animação.`,
      show`o agente para sob o bloco Storyboard; os blocos Storyboard e Animação voltam a ser contornos, e o agente os preenche de novo, um de cada vez; os blocos Fontes e Roteiro continuam preenchidos``100%`(
        (s) => {
          s.play(helper.group.animate.moveTo([AGENT_X, LANE_Y]), { rateFunc: m.linear });
          s.play(helper.group.animate.moveTo([storyboard.center[0], LANE_Y]), { rateFunc: m.linear });
          s.play(...storyboard.empty(), ...animation.empty(), check2.drop(), check3.drop());
          s.play(...storyboard.fill(), check2.lift());
          s.play(helper.group.animate.moveTo([animation.center[0], LANE_Y]), { rateFunc: m.linear });
          s.play(...animation.fill(), check3.lift());
        },
      ),

      paragraph`o site só muda quando o agente o monta de novo, e então a pessoa recarrega a página.`({
        sources: [METHOD, SITE],
      }),
      say`Depois o agente monta o site de novo.`,
      show`uma linha curta em verde-azulado sai do bloco Animação, desce pelo agente até o navegador e vira um trecho da barra de reprodução``60%`(
        (s) => {
          s.play(m.Create(rebuilt));
          s.play(rebuilt.animate.moveTo([animation.center[0] - 0.8, LANE_Y]), { rateFunc: m.linear });
          s.play(m.Transform(rebuilt, newSection));
        },
      ),
      say`A pessoa recarrega a página e vê a mudança.`,
      show`a barra de reprodução se esvazia e o cursor volta ao começo; depois o cursor corre pelo trecho novo``80%`(
        (s) => {
          s.play(m.FadeOut(watched), win.progress(0), { runTime: 0.4 });
          s.add(through);
          s.play(m.Create(through, { rateFunc: m.linear }), win.progress(0.85), { rateFunc: m.linear });
        },
      ),

      paragraph`quando a pessoa gosta do vídeo o trabalho está pronto, e o agente exporta um arquivo MP4 para enviá-lo.`(
        {
          sources: [SHARE, METHOD],
        },
      ),
      say`Quando a pessoa gosta do vídeo, o trabalho está pronto.`,
      show`o cursor corre até o fim da barra de reprodução``40%`((s) => {
        s.add(rest);
        s.play(m.Create(rest, { rateFunc: m.linear }), win.progress(1), { rateFunc: m.linear });
      }),
      say`Para enviá-lo a outras pessoas, o agente exporta um arquivo MP4.`,
      show`o agente leva um pequeno bloco cinza de arquivo, do fim da cadeia até a pessoa``40%`((s) => {
        s.play(m.FadeIn(file));
        s.play(helper.group.animate.moveTo([END_X, LANE_Y]), { rateFunc: m.linear });
        s.play(file.animate.moveTo([END_X - 0.55, LANE_Y]));
        s.play(helper.group.animate.moveTo([AGENT_X, LANE_Y]), file.animate.moveTo([AGENT_X - 0.55, LANE_Y]), {
          rateFunc: m.linear,
        });
        s.play(helper.group.animate.moveTo([AGENT_X, ACTORS_Y]), file.animate.moveTo([PERSON_X + 0.9, ACTORS_Y]));
      }),

      paragraph`resumo: um pedido vira quatro peças verificadas em cadeia, a voz marca o relógio, e uma mudança volta só até onde precisa.`(
        {
          sources: [METHOD, START, NARRATION],
        },
      ),
      say`Um pedido vira quatro peças em cadeia, e cada uma passa pela sua verificação.`,
      show`o navegador e o arquivo saem; a cadeia vai para a metade esquerda e se preenche de novo, bloco a bloco, e cada barra de verificação sobe``100%`(
        (s) => {
          s.play(
            m.FadeOut(win.group, through, rest, rebuilt, file, helper.group),
            ...top.tiles.flatMap((t) => t.empty()),
            ...top.checks.map((k) => k.drop()),
          );
          s.play(
            m.ReplacementTransform(top.group, left.group),
            m.ReplacementTransform(
              m.VGroup(...top.checks.map((k) => k.bar)),
              m.VGroup(...left.checks.map((k) => k.bar)),
            ),
          );
          for (const [i, t] of left.tiles.entries()) {
            s.play(...t.fill(), left.checks[i]?.lift() ?? m.Wait());
          }
        },
      ),
      say`A voz marca o relógio, então cada imagem se move junto com as suas palavras.`,
      show`na metade direita, volta uma pequena linha de tempo com suas barras verdes e marcas brancas, e as barras âmbar descem sob as suas primeiras marcas``60%`(
        (s) => {
          s.play(m.FadeIn(clock.line, ...clock.bars, ...clock.ticks));
          s.play(m.LaggedStart(...clock.moves.map((x) => m.FadeIn(x, { shift: [0, 0.3] })), { lagRatio: 0.5 }));
        },
      ),
      say`A pessoa assiste, e uma mudança volta só até onde precisa.`,
      show`uma linha em verde-azulado corre da pessoa de volta pela cadeia até o bloco Storyboard, e os dois últimos blocos se esvaziam e se preenchem de novo``60%`(
        (s) => {
          s.add(request2);
          const path: m.Point[] = [[1.85, REQUEST_Y], [1.85, 0.9], left.tiles[2]?.center ?? [0, 0]];
          for (const p of path) s.play(request2.animate.moveTo(p), { rateFunc: m.linear });
          s.play(m.FadeOut(request2));
          const [, , storyboard2, animation2] = left.tiles;
          const [, , c2, c3] = left.checks;
          if (storyboard2 == null || animation2 == null || c2 == null || c3 == null) throw new Error("four tiles");
          s.play(...storyboard2.empty(), ...animation2.empty(), c2.drop(), c3.drop());
          s.play(...storyboard2.fill(), c2.lift());
          s.play(...animation2.fill(), c3.lift());
        },
      ),
    ];
  },
});
