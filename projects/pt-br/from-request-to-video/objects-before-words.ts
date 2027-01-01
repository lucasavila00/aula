import { AulaChapter, pronounce, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { objectsBeforeWords } from "example-kit/request-video";

const METHOD = "../../packages/aula-method/METHOD.md";
const RULES = "../../packages/aula-method/RULES.md";
const MOON = "notes/from-request-to-video/national-geographic-fases-da-lua.md";

export default AulaChapter({
  id: "objects-before-words",
  heading: say`Os objetos antes das palavras`,
  metaphor: "a Lua: um esboço no plano vira um desenho pronto, e a página mostra se o desenho é verdadeiro.",
  ambientMotion: "drift",
  timeline: () => {
    const moves = objectsBeforeWords();
    return [
      paragraph`o plano lista os capítulos e os objetos: as coisas que o vídeo mostra mais de uma vez.`({
        sources: [METHOD],
      }),
      say`Depois o agente faz um plano, com os capítulos e os objetos que o vídeo mostra mais de uma vez.`,
      show`o robô aparece na borda esquerda, e o plano, uma prancheta vazia, sai dele e cresce no centro``50%`(
        moves.openPlan,
      ),
      say`No vídeo da Lua, são o Sol, a Terra e a Lua.`,
      show`os esboços do Sol, da Terra e da Lua aparecem na prancheta, um após o outro, de cima para baixo``80%`(
        moves.listObjects,
      ),

      paragraph`o agente desenha os objetos antes de escrever o roteiro.`({ sources: [METHOD] }),
      say`O agente desenha os três antes de escrever o roteiro.`,
      show`a prancheta vai para a esquerda, ao lado do robô; cada esboço deixa uma cópia que vai para a direita e vira um desenho grande e pronto: o Sol, depois a Terra, depois a Lua com a metade DIREITA clara``90%`(
        moves.drawObjects,
      ),
      say`O espectador precisa reconhecer cada um, mesmo quando é pequeno.`,
      show`os três desenhos encolhem até o menor tamanho, e continuam nítidos``50%`(moves.shrinkObjects),

      paragraph`o agente compara cada desenho com as fontes, e corrige o que é falso.`({
        sources: [METHOD, MOON],
      }),
      say`Depois o agente compara cada desenho com as fontes.`,
      show`a página toma o lugar da prancheta enquanto os desenhos crescem de novo; a lupa vai da página, por cima do Sol e da Terra, até a Lua, e para ali``100%`(
        moves.compare,
      ),
      say`O Sol está à esquerda, e esta Lua tem o lado claro à direita.`,
      show`a lupa sai; o Sol e a Terra ficam um pouco menores, e a Lua cresce entre eles, com a metade escura voltada para o Sol; uma cruz vermelha aparece nela``60%`(
        moves.findMistake,
      ),
      say`O agente desenha a Lua de novo, com o lado claro voltado para o ${pronounce("Sol", { ipa: "ˈsɔw" })}.`,
      show`a Lua com a metade esquerda clara toma o lugar da errada; a cruz vira um visto branco``40%`(moves.drawAgain),

      paragraph`cada objeto é desenhado uma vez, e todos os capítulos usam o mesmo desenho.`({
        sources: [METHOD, RULES],
      }),
      say`Nenhum capítulo desenha a sua própria Lua.`,
      show`a página, o robô, o Sol e a Terra somem com o visto; a Lua sobe, e três painéis vazios se abrem em fileira embaixo dela``60%`(
        moves.openPanels,
      ),
      say`Todos usam este mesmo desenho.`,
      show`uma cópia da Lua vai da Lua grande para dentro de cada painel``70%`(moves.useTheMoon),
    ];
  },
});
