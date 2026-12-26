import { AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { wordsAndPicturesTogether } from "example-kit/request-video";

import { SENTENCE } from "./texts.ts";

const METHOD = "../../packages/aula-method/METHOD.md";
const RULES = "../../packages/aula-method/RULES.md";
const REVIEW = "../../packages/aula-method/REVIEW.md";
const CHAPTERS = "../../packages/aula-method/reference/chapters.md";
const MOON = "notes/from-request-to-video/nasa-fases-de-la-luna.md";

export default AulaChapter({
  id: "words-and-pictures-together",
  heading: say`Palabras e imágenes juntas`,
  metaphor:
    "el guion gráfico: un cuadro con un boceto adentro y su frase debajo, que luego se convierte en una fila de tres.",
  ambientMotion: "drift",
  timeline: () => {
    const moves = wordsAndPicturesTogether(SENTENCE);
    return [
      paragraph`el guion es lo que dice el narrador.`({ sources: [CHAPTERS, MOON] }),
      say`Ahora el agente escribe el guion, las palabras que dice el narrador.`,
      show`el robot aparece a la izquierda, y una línea de trazos verde azulados sale de él hacia el centro``50%`(
        moves.writeWords,
      ),
      say`Una frase dice que la Luna gira alrededor de la Tierra.`,
      show`los trazos verde azulados se convierten en una frase legible: La Luna gira alrededor de la Tierra.``50%`(
        moves.readSentence,
      ),

      paragraph`el guion gráfico es una nota de texto para cada imagen; este video dibuja la nota como un boceto.`({
        sources: [CHAPTERS, METHOD, RULES],
      }),
      say`El guion gráfico tiene una nota para cada imagen.`,
      show`el robot desaparece; la frase baja, y el cuadro vacío de un panel se abre arriba de ella``50%`(
        moves.openFrame,
      ),
      say`Una nota describe la imagen con palabras, y aquí aparece como un boceto.`,
      show`en el cuadro aparece el boceto blanco: el Sol, la Tierra, la órbita y la Luna sobre ella``60%`(
        moves.sketchNote,
      ),

      paragraph`cada idea hablada recibe un cambio en la pantalla, y las imágenes funcionan sin sonido.`({
        sources: [RULES],
      }),
      say`El agente escribe las palabras y las notas juntas, con un cambio en la pantalla para cada idea.`,
      show`el guion gráfico se encoge y va a la izquierda, y su frase se convierte en trazos verde azulados; otros dos guiones gráficos salen de él hacia la derecha, también con trazos, y con la Luna más adelante en su órbita``70%`(
        moves.addPieces,
      ),
      say`Incluso sin sonido, las imágenes deben mostrar lo que pasa.`,
      show`las palabras verde azuladas desaparecen; en los tres bocetos, uno tras otro, la Luna recorre una parte de su camino``60%`(
        moves.playWithNoWords,
      ),

      paragraph`un segundo agente, que no escribió el texto, lo compara con las fuentes antes de que se mueva cualquier imagen.`(
        {
          sources: [METHOD, REVIEW],
        },
      ),
      say`Un segundo agente, que no escribió el texto, lo lee todo.`,
      show`las palabras verde azuladas vuelven debajo de los bocetos; los tres guiones gráficos se encogen y van a la izquierda para hacer lugar, y un segundo robot entra por la derecha con una página``60%`(
        moves.bringReviewer,
      ),
      say`Compara cada frase con las fuentes,`,
      show`la lupa sale del segundo robot y pasa desde la página por las tres líneas de palabras``100%`(
        moves.compareWords,
      ),
      say`y solo entonces pueden moverse las imágenes.`,
      show`cada guion gráfico recibe una marca blanca, de izquierda a derecha``60%`(moves.passCheck),
    ];
  },
});
