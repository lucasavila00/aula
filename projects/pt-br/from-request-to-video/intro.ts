import { AulaIntro, pronounce, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { intro } from "example-kit/request-video";

const README = "../../README.md";
const METHOD = "../../packages/aula-method/METHOD.md";
const MOON = "notes/from-request-to-video/national-geographic-fases-da-lua.md";

export default AulaIntro({
  metaphor: "o laptop com o vídeo da Lua: o que as palavras de uma pessoa viram.",
  ambientMotion: "drift",
  timeline: () => {
    const moves = intro();
    return [
      paragraph`uma pessoa recebe um vídeo a partir de palavras simples, sem código.`({
        sources: [README, METHOD, MOON],
      }),
      say`Nesta tela, a Lua gira em torno da Terra, com a metade clara sempre voltada para o ${pronounce("Sol", { ipa: "ˈsɔw" })}.`,
      show`um laptop aparece no centro; na tela, a Lua dá mais de meia volta em torno da Terra, com o lado claro sempre voltado para o Sol``20%`(
        moves.theMoonGoesAround,
      ),
      say`Uma pessoa pediu isso com palavras simples, sem escrever código.`,
      show`o laptop encolhe e vai para a direita; a pessoa aparece à esquerda, e um balão com a Lua dentro sai da pessoa``30%`(
        moves.aPersonAsked,
      ),
      say`Este vídeo acompanha esse pedido, das palavras até a tela.`,
      show`a pessoa some; o balão vai para a borda esquerda e o laptop, para a borda direita, e uma seta cresce do balão até o laptop``30%`(
        moves.fromTheWordsToTheScreen,
      ),
    ];
  },
});
