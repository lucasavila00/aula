import { AulaChapter, pronounce, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { codeDrawsEachNote } from "example-kit/request-video";

const METHOD = "../../packages/aula-method/METHOD.md";
const RULES = "../../packages/aula-method/RULES.md";
const REVIEW = "../../packages/aula-method/REVIEW.md";
const CHAPTERS = "../../packages/aula-method/reference/chapters.md";

export default AulaChapter({
  id: "code-draws-each-note",
  heading: say`O código desenha cada nota`,
  metaphor: "o painel: o código transforma o esboço branco dentro dele numa imagem pronta que se move.",
  ambientMotion: "drift",
  timeline: () => {
    const moves = codeDrawsEachNote();
    return [
      paragraph`um trecho de código desenha a imagem de cada nota, e a move.`({ sources: [METHOD, CHAPTERS] }),
      say`Agora o agente escreve código, um pedaço para cada nota.`,
      show`um painel com o esboço aparece no centro e o robô, à direita; uma peça âmbar de código sai do robô e para ao lado do painel``50%`(
        moves.writeCode,
      ),
      say`O código desenha a imagem que a nota descreve,`,
      show`a peça de código empurra o painel; o esboço branco vira o Sol, a Terra e a Lua prontos, da esquerda para a direita``70%`(
        moves.drawPicture,
      ),
      say`e faz a Lua girar em torno da Terra.`,
      show`a Lua dá meia volta em torno da Terra, com o lado claro sempre voltado para o Sol``100%`(moves.moveMoon),

      paragraph`o aula encontra os erros que um programa consegue medir, como uma coisa perto demais da borda.`({
        sources: [METHOD, RULES],
      }),
      say`O aula encontra os erros que um programa consegue medir.`,
      show`a peça de código leva o Sol para a esquerda, até o Sol ficar em cima da borda do painel``60%`(
        moves.moveSunToEdge,
      ),
      say`Este Sol está perto demais da borda, então o agente o coloca de volta no lugar.`,
      show`uma cruz vermelha aparece no Sol; a peça de código leva o Sol de volta para o lugar, e a cruz vira um visto branco``80%`(
        moves.moveSunBack,
      ),

      paragraph`um segundo agente compara cada imagem com a sua nota, e uma imagem errada volta para o código.`({
        sources: [METHOD, REVIEW],
      }),
      say`Depois um segundo agente compara cada imagem com a sua nota.`,
      show`o visto, a peça de código e o robô somem; o painel pronto vai para a direita, e o esboço da nota sai dele para a esquerda; o segundo robô aparece entre os dois, e a sua lupa passa por baixo dele, do esboço até a imagem``100%`(
        moves.compare,
      ),
      say`Na nota, a Lua gira em torno da Terra.`,
      show`no esboço, a Lua anda uma parte do caminho em torno da Terra``90%`(moves.playNote),
      say`Nesta imagem, ela gira em torno do ${pronounce("Sol", { ipa: "ˈsɔw" })}.`,
      show`no painel pronto, a Lua sai da órbita e balança em torno do lado direito do Sol, com o lado claro sempre voltado para ele; uma cruz vermelha aparece nela``90%`(
        moves.playMistake,
      ),
      say`O agente corrige o código, e as palavras ficam como estão.`,
      show`a lupa sai, e a peça de código volta para o lado do painel pronto; a Lua volta para a órbita e segue por ela, em torno da Terra, e a cruz vira um visto branco``70%`(
        moves.correctPicture,
      ),
    ];
  },
});
