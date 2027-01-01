import { AulaChapter, pronounce, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { codeDrawsEachNote } from "example-kit/request-video";

const METHOD = "../../packages/aula-method/METHOD.md";
const RULES = "../../packages/aula-method/RULES.md";
const REVIEW = "../../packages/aula-method/REVIEW.md";
const CHAPTERS = "../../packages/aula-method/reference/chapters.md";

export default AulaChapter({
  id: "code-draws-each-note",
  heading: say`El código dibuja cada nota`,
  metaphor: "el panel: el código convierte el boceto blanco que tiene adentro en una imagen terminada que se mueve.",
  ambientMotion: "drift",
  timeline: () => {
    const moves = codeDrawsEachNote();
    return [
      paragraph`un trozo de código dibuja la imagen de cada nota, y la mueve.`({ sources: [METHOD, CHAPTERS] }),
      say`Ahora el agente escribe código, una parte para cada nota.`,
      show`un panel con el boceto aparece en el centro y el robot, a la derecha; una ficha ámbar de código sale del robot y se detiene al lado del panel``50%`(
        moves.writeCode,
      ),
      say`El código dibuja la imagen que describe la nota,`,
      show`la ficha de código empuja el panel; el boceto blanco se convierte en el Sol, la Tierra y la Luna terminados, de izquierda a derecha``70%`(
        moves.drawPicture,
      ),
      say`y hace girar la Luna alrededor de la Tierra.`,
      show`la Luna da media vuelta alrededor de la Tierra, con el lado claro siempre hacia el Sol``100%`(
        moves.moveMoon,
      ),

      paragraph`aula encuentra los errores que un programa puede medir, como una cosa demasiado cerca del borde.`({
        sources: [METHOD, RULES],
      }),
      say`aula encuentra los errores que un programa puede medir.`,
      show`la ficha de código lleva el Sol a la izquierda, hasta que el Sol queda sobre el borde del panel``60%`(
        moves.moveSunToEdge,
      ),
      say`Este Sol está demasiado cerca del borde, así que el agente lo devuelve a su lugar.`,
      show`una cruz roja aparece en el Sol; la ficha de código devuelve el Sol a su lugar, y la cruz se convierte en una marca blanca``80%`(
        moves.moveSunBack,
      ),

      paragraph`un segundo agente compara cada imagen con su nota, y una imagen equivocada vuelve al código.`({
        sources: [METHOD, REVIEW],
      }),
      say`Luego un segundo agente compara cada imagen con su nota.`,
      show`la marca, la ficha de código y el robot desaparecen; el panel terminado va a la derecha, y el boceto de la nota sale de él hacia la izquierda; el segundo robot aparece entre los dos, y su lupa pasa por debajo de él, del boceto a la imagen``100%`(
        moves.compare,
      ),
      say`En la nota, la Luna gira alrededor de la Tierra.`,
      show`en el boceto, la Luna recorre una parte de su camino alrededor de la Tierra``90%`(moves.playNote),
      say`En esta imagen, gira alrededor del ${pronounce("Sol", { ipa: "ˈsol" })}.`,
      show`en el panel terminado, la Luna sale de su órbita y se balancea alrededor del lado derecho del Sol, con el lado claro siempre hacia él; una cruz roja aparece en ella``90%`(
        moves.playMistake,
      ),
      say`El agente corrige el código, y las palabras quedan como están.`,
      show`la lupa sale, y la ficha de código vuelve al lado del panel terminado; la Luna vuelve a su órbita y sigue por ella, alrededor de la Tierra, y la cruz se convierte en una marca blanca``70%`(
        moves.correctPicture,
      ),
    ];
  },
});
