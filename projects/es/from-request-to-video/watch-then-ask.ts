import { AulaChapter, pronounce, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { watchThenAsk } from "example-kit/request-video";

import { STEP_NAMES } from "./texts.ts";

const START = "../../packages/aula-homepage/docs/index.html";
const WATCH = "../../packages/aula-homepage/docs/watch.html";
const METHOD = "../../packages/aula-method/METHOD.md";
const CHAPTERS = "../../packages/aula-method/reference/chapters.md";
const CLOCKS = "../../docs/adr/59-speech-is-one-sentence.md";

export default AulaChapter({
  id: "watch-then-ask",
  heading: say`Primero ver, luego pedir`,
  metaphor: "la laptop y la fila de los cinco pasos: una petición de cambio va a un paso, y el resto se queda.",
  ambientMotion: "drift",
  timeline: () => {
    const moves = watchThenAsk(STEP_NAMES);
    return [
      paragraph`la persona ve el video, y pide un cambio con palabras sencillas.`({ sources: [WATCH, METHOD] }),
      say`La persona ve el video terminado, y pide un cambio con palabras sencillas.`,
      show`la laptop aparece en el centro con la Luna en su camino, y la persona, a la izquierda; un globo sale de la persona``70%`(
        moves.askForChange,
      ),
      say`Esta persona quiere un Sol naranja.`,
      show`en el globo, un Sol amarillo se vuelve naranja``50%`(moves.askForOrange),

      paragraph`un cambio vuelve al paso que rechaza, y el resto se queda.`({ sources: [METHOD, WATCH] }),
      say`El cambio vuelve al paso donde se hizo el ${pronounce("Sol", { ipa: "ˈsol" })}.`,
      show`la persona desaparece; la laptop se encoge y sube a la derecha; los cinco pasos salen de ella, cada uno con su marca; el globo va al tercer paso, Objetos, la marca de ese paso desaparece, y el enfoque va al globo y a ese paso``100%`(
        moves.goBackToStep,
      ),
      say`El agente dibuja ese Sol otra vez, y revisa las imágenes donde aparece.`,
      show`el Sol del tercer paso se vuelve naranja y su marca vuelve; el enfoque vuelve a todo el cuadro; la marca del quinto paso desaparece, su Sol se vuelve naranja, la lupa pasa sobre el panel, y la marca vuelve; después el Sol de la laptop se vuelve naranja``100%`(
        moves.drawSunAgain,
      ),
      say`Los datos, el plan y las palabras quedan como están.`,
      show`la luz va a la página, el plan y el storyboard, cada uno con su nombre y su marca``30%`(
        moves.lightKeptSteps,
      ),

      paragraph`repaso: cinco pasos revisados, imágenes que siguen la voz, y una petición que lo empieza todo.`({
        sources: [METHOD, CHAPTERS, CLOCKS, START],
      }),
      say`Una petición se convierte en un video en cinco pasos,`,
      show`la luz vuelve a todo el cuadro; la laptop, el globo y las marcas desaparecen, y la fila de los cinco pasos va al medio del cuadro``80%`(
        moves.showSteps,
      ),
      say`y cada uno tiene su revisión.`,
      show`cada paso recibe su marca, de izquierda a derecha``80%`(moves.checkSteps),
      say`Las imágenes siguen la voz,`,
      show`los primeros cuatro pasos salen; el panel crece en el centro, y las barras verdes suben debajo de él, arriba de la franja de los subtítulos``80%`(
        moves.showVoice,
      ),
      say`y cada una empieza con sus palabras.`,
      show`la línea blanca corre sobre las barras, y la Luna gira alrededor de la Tierra``100%`(moves.startWithWords),
      say`Tu video empieza con una petición sencilla a un agente de IA.`,
      show`el panel y las barras desaparecen, y aparecen la persona y el robot del primer capítulo; el globo con la Luna sale de la persona y va hasta el robot``80%`(
        moves.askAgain,
      ),
    ];
  },
});
