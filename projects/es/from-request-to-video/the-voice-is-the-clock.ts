import { AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { theVoiceIsTheClock } from "example-kit/request-video";

const CHAPTERS = "../../packages/aula-method/reference/chapters.md";
const CLOCKS = "../../docs/adr/59-speech-is-one-sentence.md";

export default AulaChapter({
  id: "the-voice-is-the-clock",
  heading: say`La voz es el reloj`,
  metaphor:
    "la voz como una fila de barras verdes de izquierda a derecha, con una línea blanca que corre sobre ella como el tiempo.",
  ambientMotion: "drift",
  timeline: () => {
    const moves = theVoiceIsTheClock();
    return [
      paragraph`cada imagen empieza a moverse con sus palabras.`({ sources: [CHAPTERS, CLOCKS] }),
      say`La voz que dice estas palabras marca el tiempo de cada imagen.`,
      show`el altavoz aparece a la izquierda, y dos grupos de barras verdes, uno para cada frase, salen de él hacia la derecha; un panel terminado aparece arriba de ellos``60%`(
        moves.showVoice,
      ),
      say`Una imagen empieza a moverse cuando empiezan sus palabras.`,
      show`una línea blanca corre sobre las barras de izquierda a derecha; al comienzo del segundo grupo, la Luna empieza a girar alrededor de la Tierra``100%`(
        moves.startWithWords,
      ),

      paragraph`una imagen que necesita más tiempo hace esperar a la voz.`({ sources: [CHAPTERS] }),
      say`La voz espera cuando una imagen necesita más tiempo.`,
      show`un tercer grupo de barras entra por la derecha, después de un hueco; la línea blanca se queda quieta en el hueco mientras la Luna completa su camino``100%`(
        moves.wait,
      ),
      say`Las palabras siguientes empiezan cuando la imagen termina.`,
      show`la línea blanca entra en el tercer grupo, y la Luna se queda quieta``90%`(moves.startNextWords),

      paragraph`mientras el agente trabaja, aula predice los tiempos sin sonido.`({ sources: [CLOCKS] }),
      say`Mientras el agente trabaja, no hay sonido.`,
      show`el altavoz y la línea blanca desaparecen, y cada grupo de barras verdes se encoge hasta su propia línea verde plana``50%`(
        moves.removeSound,
      ),
      say`aula predice cuánto dura cada frase, porque eso es rápido.`,
      show`cada línea plana recibe sus dos extremos, una línea tras otra de izquierda a derecha, y nada suena``50%`(
        moves.predictTimes,
      ),

      paragraph`para el video final, aula hace la voz real y toma los tiempos de ella.`({ sources: [CLOCKS] }),
      say`Para el video final, aula hace la voz real, y toma de ella los tiempos.`,
      show`el altavoz vuelve, y cada grupo de barras verdes crece desde su propia línea plana, un poco más largo que ella``60%`(
        moves.makeVoice,
      ),
      say`Las imágenes siguen la voz que oye el espectador.`,
      show`la línea blanca vuelve y corre sobre las barras de izquierda a derecha, y la Luna gira alrededor de la Tierra junto con ella``100%`(
        moves.followVoice,
      ),
    ];
  },
});
