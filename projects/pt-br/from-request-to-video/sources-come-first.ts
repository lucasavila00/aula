import { AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { sourcesComeFirst } from "example-kit/request-video";

import { PASSAGE } from "./texts.ts";

const ASK = "../../packages/aula-homepage/docs/ask.html";
const METHOD = "../../packages/aula-method/METHOD.md";
const RULES = "../../packages/aula-method/RULES.md";
const RESEARCH = "../../packages/aula-method/skills/aula-video-research/SKILL.md";
const MOON = "notes/from-request-to-video/national-geographic-fases-da-lua.md";

export default AulaChapter({
  id: "sources-come-first",
  heading: say`As fontes vêm primeiro`,
  metaphor: "a página: os fatos saem dela como trechos, e um fio liga cada frase à página de onde ela vem.",
  ambientMotion: "drift",
  timeline: () => {
    const moves = sourcesComeFirst(PASSAGE);
    return [
      paragraph`a pessoa dá as fontes, ou o agente as encontra.`({ sources: [ASK, RESEARCH] }),
      say`A primeira etapa precisa de fontes, e a pessoa pode dar arquivos ou links.`,
      show`a pessoa aparece à esquerda e o robô, à direita; uma página sai da pessoa e vai até o robô``70%`(
        moves.givePage,
      ),
      say`Ou ela dá só o assunto, e o agente procura as fontes.`,
      show`o robô sai pela borda direita e volta com uma segunda página, que para ao lado da primeira``60%`(
        moves.findPage,
      ),

      paragraph`o agente salva trechos de uma fonte palavra por palavra, e cada fato do roteiro vem deles.`({
        sources: [RESEARCH, METHOD, MOON],
      }),
      say`O agente copia os trechos que o vídeo pode usar, palavra por palavra.`,
      show`a pessoa e a primeira página somem, e o robô fica menor na borda direita; a segunda página vai para a esquerda e cresce; uma linha de texto dela se destaca e sai para o centro como palavras brancas legíveis: O Sol sempre ilumina metade da Lua.``80%`(
        moves.copyPassage,
      ),
      say`Cada fato do roteiro vem de um trecho como este.`,
      show`palavras verde-azuladas saem do trecho e param embaixo dele; um fio cinza fino liga essas palavras à página``50%`(
        moves.writeFact,
      ),

      paragraph`uma frase sem fonte é removida, e o agente não adivinha.`({
        sources: [RULES, ASK, RESEARCH],
      }),
      say`O agente remove qualquer frase que não tenha fonte.`,
      show`uma segunda linha de palavras verde-azuladas sai do robô, sem fio até a página; o robô a empurra para baixo e para fora do quadro``70%`(
        moves.removeSentence,
      ),
      say`Quando nenhuma fonte responde a uma pergunta, o agente avisa a pessoa.`,
      show`o trecho e as palavras verde-azuladas somem, a página encolhe e vai para o centro, e a pessoa volta à esquerda; um balão com a Terra dentro sai do robô, passa por cima da página, onde nenhuma linha se destaca, e segue até a pessoa``80%`(
        moves.askThePerson,
      ),
      say`Ele não inventa uma resposta.`,
    ];
  },
});
