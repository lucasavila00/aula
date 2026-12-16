import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "example-kit";
import aRequestBecomesAVideo from "./a-request-becomes-a-video.ts";
import sourcesComeFirst from "./sources-come-first.ts";
import wordsAndPicturesTogether from "./words-and-pictures-together.ts";
import codeDrawsEachNote from "./code-draws-each-note.ts";
import theVoiceIsTheClock from "./the-voice-is-the-clock.ts";
import watchThenAsk from "./watch-then-ask.ts";
import { chain } from "./objects.ts";

export default AulaVideo({
  id: "from-request-to-video",
  music: { seed: "from-request-to-video-es-419" },
  title: say`De la petición al video`,
  // The readings of the English words of the method, as Spanish speakers say them.
  theme: m.mergeTheme(theme, {
    narration: {
      lexicon: {
        say: { say: "sei" },
        show: { say: "chou" },
        TypeScript: { say: "taipscript" },
        export: { say: "ekspórt" },
        preview: { say: "priviú" },
        MP4: { say: "eme pe cuatro" },
      },
    },
  }),
  storyboard: `Cómo una petición en palabras sencillas se vuelve un video narrado de aula, a grandes rasgos: la persona, el agente, los cuatro recursos del método y sus verificaciones, la voz como reloj, y la visualización. Cada afirmación viene de un archivo de este repositorio; cada párrafo nombra sus archivos en \`sources\`.

Objetos recurrentes:
- La persona: una figura blanca pequeña (una cabeza circular sobre un cuerpo redondeado) a la izquierda del cuadro. El agente: un cuadrado blanco redondeado y pequeño con dos puntos por ojos. Un segundo agente (el revisor) es la misma figura. Ambos actúan: llevan, empujan y sueltan objetos.
- La petición: una línea corta verde azulada de palabras que viaja de la persona al agente.
- La cadena: cuatro fichas redondeadas en fila de izquierda a derecha, unidas por flechas grises, cada una con su nombre encima: Fuentes (una pila de páginas grises), Guion (líneas verde azuladas), Guion gráfico (líneas verde azuladas en cuadros pequeños), Animación (un enchufe ámbar). Una ficha de contorno falta; una ficha llena está hecha.
- La verificación: una barra gris corta sobre la flecha después de una ficha. Se levanta cuando su ficha pasa. Un hallazgo es un punto rojo con una cruz oscura que rueda de vuelta a la ficha que rechaza.
- La pila de fuentes: páginas grises; un hilo gris fino une un párrafo a su página.
- La columna de tiempo: un capítulo como una pila vertical de fichas, en orden de tiempo. Un párrafo es una barra gris fina, un say es una ficha verde azulada con líneas cortas de palabras, un show es una ficha ámbar con una ranura a su derecha. Un enchufe ámbar en la ranura es su animación; una ranura vacía aún no la tiene.
- El marco de video: un rectángulo 16:9 con una barra gris de reproducción, dentro de una ventana azul de navegador.
- La línea de tiempo: una línea horizontal. Una barra verde es audio hablado, una marca blanca corta es el comienzo de una palabra, una barra ámbar bajo la línea es un movimiento.
- aula: una caja violeta, los comandos que leen la carpeta.

Colores: el verde azulado es texto (la petición, las palabras del say y las notas), el ámbar es código que se ejecuta (la animación), el verde es audio de narración, el azul es el navegador, el violeta es aula, el rojo es un hallazgo, el blanco es un actor (la persona, los agentes). El gris es estructura.

Los números hablados son exactos: cuatro recursos, una décima de segundo antes de la primera palabra, una espera de un segundo.`,
  thumbnail: () => chain({ made: 4, named: true }).group,
  chapters: [
    aRequestBecomesAVideo,
    sourcesComeFirst,
    wordsAndPicturesTogether,
    codeDrawsEachNote,
    theVoiceIsTheClock,
    watchThenAsk,
  ],
});
