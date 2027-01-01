import { AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { theVoiceIsTheClock } from "example-kit/request-video";

const CHAPTERS = "../../packages/aula-method/reference/chapters.md";
const CLOCKS = "../../docs/adr/59-speech-is-one-sentence.md";

export default AulaChapter({
  id: "the-voice-is-the-clock",
  heading: say`A voz é o relógio`,
  metaphor:
    "a voz como uma fileira de barras verdes da esquerda para a direita, com uma linha branca que corre sobre ela como o tempo.",
  ambientMotion: "drift",
  timeline: () => {
    const moves = theVoiceIsTheClock();
    return [
      paragraph`cada imagem começa a se mover com as suas palavras.`({ sources: [CHAPTERS, CLOCKS] }),
      say`A voz que fala essas palavras marca o tempo de cada imagem.`,
      show`o alto-falante aparece à esquerda, e dois grupos de barras verdes, um para cada frase, saem dele para a direita; um painel pronto aparece acima deles``60%`(
        moves.showVoice,
      ),
      say`Uma imagem começa a se mover quando as suas palavras começam.`,
      show`uma linha branca corre sobre as barras da esquerda para a direita; no começo do segundo grupo, a Lua começa a girar em torno da Terra``100%`(
        moves.startWithWords,
      ),

      paragraph`uma imagem que precisa de mais tempo faz a voz esperar.`({ sources: [CHAPTERS] }),
      say`A voz espera quando uma imagem precisa de mais tempo.`,
      show`um terceiro grupo de barras entra pela direita, depois de um vão; a linha branca fica parada no vão enquanto a Lua completa o caminho``100%`(
        moves.wait,
      ),
      say`As próximas palavras começam quando a imagem termina.`,
      show`a linha branca entra no terceiro grupo, e a Lua fica parada``90%`(moves.startNextWords),

      paragraph`enquanto o agente trabalha, o aula prevê os tempos sem som.`({ sources: [CLOCKS] }),
      say`Enquanto o agente trabalha, não há som.`,
      show`o alto-falante e a linha branca somem, e cada grupo de barras verdes encolhe até virar a sua própria linha verde reta``50%`(
        moves.removeSound,
      ),
      say`O aula prevê quanto tempo dura cada frase, porque isso é rápido.`,
      show`cada linha reta ganha as suas duas pontas, uma linha após a outra da esquerda para a direita, e nada toca``50%`(
        moves.predictTimes,
      ),

      paragraph`para o vídeo final, o aula faz a voz de verdade e tira os tempos dela.`({ sources: [CLOCKS] }),
      say`Para o vídeo final, o aula faz a voz de verdade, e usa os tempos dela.`,
      show`o alto-falante volta, e cada grupo de barras verdes cresce a partir da sua própria linha reta, um pouco mais comprido do que ela``60%`(
        moves.makeVoice,
      ),
      say`As imagens seguem a voz que o espectador ouve.`,
      show`a linha branca volta e corre sobre as barras da esquerda para a direita, e a Lua gira em torno da Terra junto com ela``100%`(
        moves.followVoice,
      ),
    ];
  },
});
