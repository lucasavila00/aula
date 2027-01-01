import { AulaChapter, pronounce, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { objectsBeforeWords } from "example-kit/request-video";

const METHOD = "../../packages/aula-method/METHOD.md";
const RULES = "../../packages/aula-method/RULES.md";
const MOON = "notes/from-request-to-video/nasa-fases-de-la-luna.md";

export default AulaChapter({
  id: "objects-before-words",
  heading: say`Los objetos antes que las palabras`,
  metaphor:
    "la Luna: un boceto en el plan se convierte en un dibujo terminado, y la página muestra si el dibujo es verdadero.",
  ambientMotion: "drift",
  timeline: () => {
    const moves = objectsBeforeWords();
    return [
      paragraph`el plan enumera los capítulos y los objetos: las cosas que el video muestra más de una vez.`({
        sources: [METHOD],
      }),
      say`Luego el agente hace un plan, con los capítulos y los objetos que el video muestra más de una vez.`,
      show`el robot aparece en el borde izquierdo, y el plan, un portapapeles vacío, sale de él y crece en el centro``50%`(
        moves.openPlan,
      ),
      say`En el video de la Luna, son el Sol, la Tierra y la Luna.`,
      show`los bocetos del Sol, la Tierra y la Luna aparecen en el portapapeles, uno tras otro, de arriba abajo``80%`(
        moves.listObjects,
      ),

      paragraph`el agente dibuja los objetos antes de escribir el guion.`({ sources: [METHOD] }),
      say`El agente los dibuja antes de escribir el guion.`,
      show`el portapapeles va a la izquierda, al lado del robot; cada boceto deja una copia que va a la derecha y se convierte en un dibujo grande y terminado: el Sol, luego la Tierra, luego la Luna con la mitad DERECHA clara``90%`(
        moves.drawObjects,
      ),
      say`El espectador debe reconocer cada uno, incluso cuando es pequeño.`,
      show`los tres dibujos se encogen hasta su menor tamaño, y siguen nítidos``50%`(moves.shrinkObjects),

      paragraph`el agente compara cada dibujo con las fuentes, y corrige lo que es falso.`({
        sources: [METHOD, MOON],
      }),
      say`Luego el agente compara cada dibujo con las fuentes.`,
      show`la página toma el lugar del portapapeles mientras los dibujos vuelven a crecer; la lupa va desde la página, por encima del Sol y la Tierra, hasta la Luna, y se detiene ahí``100%`(
        moves.compare,
      ),
      say`El Sol está a la izquierda, y esta Luna tiene el lado claro a la derecha.`,
      show`la lupa sale; el Sol y la Tierra se hacen un poco más pequeños, y la Luna crece entre ellos, con la mitad oscura hacia el Sol; una cruz roja aparece en ella``60%`(
        moves.findMistake,
      ),
      say`El agente dibuja la Luna otra vez, con el lado claro hacia el ${pronounce("Sol", { ipa: "ˈsol" })}.`,
      show`la Luna con la mitad izquierda clara toma el lugar de la equivocada; la cruz se convierte en una marca blanca``40%`(
        moves.drawAgain,
      ),

      paragraph`cada objeto se dibuja una vez, y todos los capítulos usan el mismo dibujo.`({
        sources: [METHOD, RULES],
      }),
      say`Ningún capítulo dibuja su propia Luna.`,
      show`la página, el robot, el Sol y la Tierra desaparecen con la marca; la Luna sube, y tres paneles vacíos se abren en fila debajo de ella``60%`(
        moves.openPanels,
      ),
      say`Todos usan este mismo dibujo.`,
      show`una copia de la Luna va desde la Luna grande hasta cada panel``70%`(moves.useTheMoon),
    ];
  },
});
