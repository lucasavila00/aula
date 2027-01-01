import { AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { wordsAndPicturesTogether } from "example-kit/request-video";

import { SENTENCE } from "./texts.ts";

const METHOD = "../../packages/aula-method/METHOD.md";
const RULES = "../../packages/aula-method/RULES.md";
const REVIEW = "../../packages/aula-method/REVIEW.md";
const CHAPTERS = "../../packages/aula-method/reference/chapters.md";
const MOON = "notes/from-request-to-video/national-geographic-fases-da-lua.md";

export default AulaChapter({
  id: "words-and-pictures-together",
  heading: say`Palavras e imagens juntas`,
  metaphor: "o storyboard: um quadro com um esboço dentro e a sua frase embaixo, que depois vira uma fileira de três.",
  ambientMotion: "drift",
  timeline: () => {
    const moves = wordsAndPicturesTogether(SENTENCE);
    return [
      paragraph`o roteiro é o que o narrador diz.`({ sources: [CHAPTERS, MOON] }),
      say`Agora o agente escreve o roteiro, as palavras que o narrador fala.`,
      show`o robô aparece à esquerda, e uma linha de traços verde-azulados sai dele para o centro``50%`(
        moves.writeWords,
      ),
      say`Uma frase diz que a Lua gira em torno da Terra.`,
      show`os traços verde-azulados viram uma frase legível: A Lua gira em torno da Terra.``50%`(moves.readSentence),

      paragraph`o storyboard é uma nota de texto para cada imagem; este vídeo desenha a nota como um esboço.`({
        sources: [CHAPTERS, METHOD, RULES],
      }),
      say`O storyboard tem uma nota para cada imagem.`,
      show`o robô some; a frase desce, e o quadro vazio de um painel se abre acima dela``50%`(moves.openFrame),
      say`Uma nota descreve a imagem em palavras, e aqui ela aparece como um esboço.`,
      show`no quadro, aparece o esboço branco: o Sol, a Terra, a órbita e a Lua nela``60%`(moves.sketchNote),

      paragraph`cada ideia falada ganha uma mudança na tela, e as imagens funcionam sem o som.`({
        sources: [RULES],
      }),
      say`O agente escreve as palavras e as notas juntas, com uma mudança na tela para cada ideia.`,
      show`o storyboard encolhe e vai para a esquerda, e a sua frase vira traços verde-azulados; mais dois storyboards saem dele para a direita, também com traços, e com a Lua mais adiante na órbita``70%`(
        moves.addPieces,
      ),
      say`Mesmo sem som, as imagens precisam mostrar o que acontece.`,
      show`as palavras verde-azuladas somem; nos três esboços, um após o outro, a Lua anda uma parte do caminho``60%`(
        moves.playWithNoWords,
      ),

      paragraph`um segundo agente, que não escreveu o texto, o compara com as fontes antes que qualquer imagem se mova.`(
        {
          sources: [METHOD, REVIEW],
        },
      ),
      say`Um segundo agente, que não escreveu o texto, lê tudo.`,
      show`as palavras verde-azuladas voltam embaixo dos esboços; os três storyboards encolhem e vão para a esquerda para abrir espaço, e um segundo robô entra pela direita com uma página``60%`(
        moves.bringReviewer,
      ),
      say`Ele compara cada frase com as fontes,`,
      show`a lupa sai do segundo robô e passa da página pelas três linhas de palavras``100%`(moves.compareWords),
      say`e só então as imagens podem se mover.`,
      show`cada storyboard recebe um visto branco, da esquerda para a direita``60%`(moves.passCheck),
    ];
  },
});
