import { AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { aRequestBecomesAVideo } from "example-kit/request-video";

import { STEP_NAMES } from "./texts.ts";

const README = "../../README.md";
const START = "../../packages/aula-homepage/docs/index.html";
const METHOD = "../../packages/aula-method/METHOD.md";
const MOON = "notes/from-request-to-video/nasa-fases-de-la-luna.md";

export default AulaChapter({
  id: "a-request-becomes-a-video",
  heading: say`Una petición se convierte en un video`,
  metaphor:
    "una fila de cinco cosas entre la petición y la laptop: el resultado de cada paso, desde la página hasta la imagen que se mueve.",
  ambientMotion: "drift",
  timeline: () => {
    const moves = aRequestBecomesAVideo(STEP_NAMES);
    return [
      paragraph`una persona le pide un video a un agente con palabras sencillas, y ve el resultado.`({
        sources: [README, START, MOON],
      }),
      say`Una persona le pide un video a un agente de IA, con palabras sencillas.`,
      show`la persona aparece a la izquierda y el robot, a la derecha; un globo con la Luna adentro sale de la persona y va hasta el robot``70%`(
        moves.ask,
      ),
      say`Este trata de la Luna.`,
      show`la Luna del globo crece, y el globo crece con ella``40%`(moves.aboutTheMoon),
      say`El agente lo hace con aula, una herramienta para videos narrados.`,
      show`el globo entra en el robot, y una laptop con el video de la Luna en la pantalla sale del robot y se detiene entre los dos``70%`(
        moves.make,
      ),
      say`La persona lo ve, sin escribir una línea de código.`,
      show`la laptop se acerca a la persona, y en la pantalla la Luna da media vuelta alrededor de la Tierra, con el lado claro siempre hacia el Sol``100%`(
        moves.watch,
      ),

      paragraph`entre la petición y la pantalla, el agente trabaja en cinco pasos, y cada uno tiene su resultado.`({
        sources: [METHOD],
      }),
      say`Este video sigue el trabajo entre la petición y la pantalla.`,
      show`la persona desaparece; la laptop se encoge y va al borde derecho, el globo con la Luna sale del lugar de la persona en el borde izquierdo, y el robot se encoge y va arriba, al centro, entre los dos``50%`(
        moves.openTheGap,
      ),
      say`El agente trabaja en cinco pasos:`,
      show`el globo y la laptop salen por los dos bordes, y el robot se queda arriba, en el centro``60%`(
        moves.clearTheRow,
      ),
      say`las fuentes,`,
      show`una página sale del robot hacia el primer lugar de la fila, con el nombre Fuentes debajo``80%`(
        moves.sources,
      ),
      say`el plan,`,
      show`una flecha crece desde la página, y el plan sale de la página hacia el segundo lugar, con el nombre Plan``80%`(
        moves.plan,
      ),
      say`los objetos,`,
      show`una flecha crece desde el plan, y el Sol, la Tierra y la Luna terminados salen de sus bocetos hacia el tercer lugar, con el nombre Objetos``80%`(
        moves.objects,
      ),
      say`el guion con su guion gráfico,`,
      show`una flecha crece desde los objetos, y un guion gráfico sale de ellos hacia el cuarto lugar, con el nombre Guion``60%`(
        moves.script,
      ),
      say`y la animación.`,
      show`una flecha crece desde el guion gráfico, y el panel terminado sale de su boceto hacia el quinto lugar, con el nombre Animación``80%`(
        moves.animation,
      ),

      paragraph`un error descubierto tarde borra el trabajo hecho después, así que cada paso se revisa antes de empezar el siguiente.`(
        { sources: [METHOD] },
      ),
      say`Un error que queda oculto cuesta el trabajo de todos los pasos que siguen.`,
      show`una cruz roja aparece en el plan; luego los objetos, el guion gráfico y el panel desaparecen, uno tras otro, con sus flechas``70%`(
        moves.mistake,
      ),
      say`Por eso el agente revisa cada paso antes de empezar el siguiente.`,
      show`el robot baja con una lupa y recorre la fila de izquierda a derecha: una marca blanca toma el lugar de la cruz en el plan, cada paso recibe su marca, y el paso siguiente vuelve después de la marca del anterior; el robot va a velocidad constante y no se detiene``100%`(
        moves.check,
      ),
    ];
  },
});
