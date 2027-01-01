import { AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { watchThenAsk } from "example-kit/request-video";

import { STEP_NAMES } from "./texts.ts";

const START = "../../packages/aula-homepage/docs/index.html";
const WATCH = "../../packages/aula-homepage/docs/watch.html";
const METHOD = "../../packages/aula-method/METHOD.md";
const CHAPTERS = "../../packages/aula-method/reference/chapters.md";
const CLOCKS = "../../docs/adr/59-speech-is-one-sentence.md";

export default AulaChapter({
  id: "watch-then-ask",
  heading: say`Primeiro assistir, depois pedir`,
  metaphor: "o laptop e a fileira das cinco etapas: um pedido de mudança vai para uma etapa, e o resto fica.",
  ambientMotion: "drift",
  timeline: () => {
    const moves = watchThenAsk(STEP_NAMES);
    return [
      paragraph`a pessoa assiste ao vídeo, e pede uma mudança com palavras simples.`({ sources: [WATCH, METHOD] }),
      say`A pessoa assiste ao vídeo pronto, e pede uma mudança com palavras simples.`,
      show`o laptop aparece no centro com a Lua no seu caminho, e a pessoa, à esquerda; um balão sai da pessoa``70%`(
        moves.askForChange,
      ),
      say`Esta pessoa quer um Sol laranja.`,
      show`no balão, um Sol amarelo fica laranja``50%`(moves.askForOrange),

      paragraph`uma mudança volta para a etapa que ela rejeita, e o resto fica.`({ sources: [METHOD, WATCH] }),
      say`A mudança volta para a etapa em que o Sol foi feito.`,
      show`a pessoa some; o laptop encolhe e sobe para a direita; as cinco etapas saem dele, cada uma com o seu visto; o balão vai até a terceira etapa, Objetos, o visto dessa etapa some, e o foco vai para o balão e essa etapa``100%`(
        moves.goBackToStep,
      ),
      say`O agente desenha esse Sol de novo, e confere as imagens em que ele aparece.`,
      show`o Sol da terceira etapa fica laranja e o visto dela volta; o foco volta ao quadro todo; o visto da quinta etapa some, o Sol dela fica laranja, a lupa passa pelo painel, e o visto volta; depois o Sol do laptop fica laranja``100%`(
        moves.drawSunAgain,
      ),
      say`Os fatos, o plano e as palavras ficam como estão.`,
      show`a luz vai para a página, o plano e o storyboard, cada um com o seu nome e o seu visto``30%`(
        moves.lightKeptSteps,
      ),

      paragraph`recapitulação: cinco etapas conferidas, imagens que seguem a voz, e um pedido que começa tudo.`({
        sources: [METHOD, CHAPTERS, CLOCKS, START],
      }),
      say`Um pedido vira um vídeo em cinco etapas,`,
      show`a luz volta ao quadro todo; o laptop, o balão e os vistos somem, e a fileira das cinco etapas vai para o meio do quadro``80%`(
        moves.showSteps,
      ),
      say`e cada uma tem a sua verificação.`,
      show`cada etapa recebe o seu visto, da esquerda para a direita``80%`(moves.checkSteps),
      say`As imagens seguem a voz,`,
      show`as quatro primeiras etapas saem; o painel cresce no centro, e as barras verdes surgem embaixo dele, acima da faixa das legendas``80%`(
        moves.showVoice,
      ),
      say`e cada uma começa com suas palavras.`,
      show`a linha branca corre sobre as barras, e a Lua gira em torno da Terra``100%`(moves.startWithWords),
      say`O seu vídeo começa com um pedido simples a um agente de IA.`,
      show`o painel e as barras somem, e a pessoa e o robô do primeiro capítulo aparecem; o balão com a Lua sai da pessoa e vai até o robô``80%`(
        moves.askAgain,
      ),
    ];
  },
});
