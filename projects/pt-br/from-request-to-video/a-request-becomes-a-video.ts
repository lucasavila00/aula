import { AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { aRequestBecomesAVideo } from "example-kit/request-video";

import { STEP_NAMES } from "./texts.ts";

const README = "../../README.md";
const START = "../../packages/aula-homepage/docs/index.html";
const METHOD = "../../packages/aula-method/METHOD.md";
const MOON = "notes/from-request-to-video/national-geographic-fases-da-lua.md";

export default AulaChapter({
  id: "a-request-becomes-a-video",
  heading: say`Um pedido vira um vídeo`,
  metaphor:
    "uma fileira de cinco coisas entre o pedido e o laptop: o resultado de cada etapa, da página até a imagem que se move.",
  ambientMotion: "drift",
  timeline: () => {
    const moves = aRequestBecomesAVideo(STEP_NAMES);
    return [
      paragraph`uma pessoa pede um vídeo a um agente com palavras simples, e assiste ao resultado.`({
        sources: [README, START, MOON],
      }),
      say`Uma pessoa pede um vídeo a um agente de IA, com palavras simples.`,
      show`a pessoa aparece à esquerda e o robô, à direita; um balão com a Lua dentro sai da pessoa e vai até o robô``70%`(
        moves.ask,
      ),
      say`Este é sobre a Lua.`,
      show`a Lua no balão cresce, e o balão cresce com ela``40%`(moves.aboutTheMoon),
      say`O agente faz o vídeo com o aula, uma ferramenta para vídeos narrados.`,
      show`o balão entra no robô, e um laptop com o vídeo da Lua na tela sai do robô e para entre os dois``70%`(
        moves.make,
      ),
      say`A pessoa assiste, sem escrever uma linha de código.`,
      show`o laptop chega mais perto da pessoa, e na tela a Lua dá meia volta em torno da Terra, com o lado claro sempre voltado para o Sol``100%`(
        moves.watch,
      ),

      paragraph`entre o pedido e a tela, o agente trabalha em cinco etapas, e cada uma tem o seu resultado.`({
        sources: [METHOD],
      }),
      say`Este vídeo acompanha o trabalho entre o pedido e a tela.`,
      show`a pessoa some; o laptop encolhe e vai para a borda direita, o balão com a Lua sai do lugar da pessoa na borda esquerda, e o robô encolhe e vai para o alto, no centro, entre os dois``50%`(
        moves.openTheGap,
      ),
      say`O agente trabalha em cinco etapas:`,
      show`o balão e o laptop saem pelas duas bordas, e o robô fica no alto, no centro``60%`(moves.clearTheRow),
      say`as fontes,`,
      show`uma página sai do robô para o primeiro lugar da fileira, com o nome Fontes embaixo``80%`(moves.sources),
      say`o plano,`,
      show`uma seta cresce a partir da página, e o plano sai da página para o segundo lugar, com o nome Plano``80%`(
        moves.plan,
      ),
      say`os objetos,`,
      show`uma seta cresce a partir do plano, e o Sol, a Terra e a Lua prontos saem dos esboços dele para o terceiro lugar, com o nome Objetos``80%`(
        moves.objects,
      ),
      say`o roteiro com o storyboard,`,
      show`uma seta cresce a partir dos objetos, e um storyboard sai deles para o quarto lugar, com o nome Roteiro``60%`(
        moves.script,
      ),
      say`e a animação.`,
      show`uma seta cresce a partir do storyboard, e o painel pronto sai do esboço dele para o quinto lugar, com o nome Animação``80%`(
        moves.animation,
      ),

      paragraph`um erro descoberto tarde apaga o trabalho feito depois dele, então cada etapa é conferida antes de a próxima começar.`(
        { sources: [METHOD] },
      ),
      say`Um erro que fica escondido custa o trabalho de todas as etapas seguintes.`,
      show`uma cruz vermelha aparece no plano; depois os objetos, o storyboard e o painel somem, um após o outro, com as suas setas``70%`(
        moves.mistake,
      ),
      say`Por isso o agente confere cada etapa antes de começar a próxima.`,
      show`o robô desce com uma lupa e passa pela fileira da esquerda para a direita: um visto branco toma o lugar da cruz no plano, cada etapa recebe o seu visto, e a etapa seguinte volta depois do visto da anterior; o robô anda em velocidade constante e não para``100%`(
        moves.check,
      ),
    ];
  },
});
