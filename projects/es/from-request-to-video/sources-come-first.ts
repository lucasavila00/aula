import { AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { sourcesComeFirst } from "example-kit/request-video";

import { PASSAGE } from "./texts.ts";

const ASK = "../../packages/aula-homepage/docs/ask.html";
const METHOD = "../../packages/aula-method/METHOD.md";
const RULES = "../../packages/aula-method/RULES.md";
const RESEARCH = "../../packages/aula-method/skills/aula-video-research/SKILL.md";
const MOON = "notes/from-request-to-video/nasa-fases-de-la-luna.md";

export default AulaChapter({
  id: "sources-come-first",
  heading: say`Las fuentes van primero`,
  metaphor:
    "la página: los datos salen de ella como fragmentos, y un hilo une cada frase con la página de donde viene.",
  ambientMotion: "drift",
  timeline: () => {
    const moves = sourcesComeFirst(PASSAGE);
    return [
      paragraph`la persona da las fuentes, o el agente las encuentra.`({ sources: [ASK, RESEARCH] }),
      say`El primer paso necesita fuentes, y la persona puede dar archivos o enlaces.`,
      show`la persona aparece a la izquierda y el robot, a la derecha; una página sale de la persona y va hasta el robot``70%`(
        moves.givePage,
      ),
      say`O bien la persona da solo el tema, y el agente busca las fuentes.`,
      show`el robot sale por el borde derecho y vuelve con una segunda página, que se detiene al lado de la primera``60%`(
        moves.findPage,
      ),

      paragraph`el agente guarda fragmentos de una fuente palabra por palabra, y cada dato del guion viene de ellos.`({
        sources: [RESEARCH, METHOD, MOON],
      }),
      say`El agente copia los fragmentos que el video puede usar, palabra por palabra.`,
      show`la persona y la primera página desaparecen, y el robot se hace más pequeño en el borde derecho; la segunda página va a la izquierda y crece; una línea de su texto se resalta y sale al centro como palabras blancas legibles: El Sol siempre ilumina una mitad de la Luna.``80%`(
        moves.copyPassage,
      ),
      say`Cada dato del guion viene de un fragmento como este.`,
      show`palabras verde azuladas salen del fragmento y se detienen debajo; un hilo gris fino une esas palabras con la página``50%`(
        moves.writeFact,
      ),

      paragraph`una frase sin fuente se elimina, y el agente no adivina.`({
        sources: [RULES, ASK, RESEARCH],
      }),
      say`El agente elimina cualquier frase que no tenga fuente.`,
      show`una segunda línea de palabras verde azuladas sale del robot, sin hilo hasta la página; el robot la empuja hacia abajo y fuera del cuadro``70%`(
        moves.removeSentence,
      ),
      say`Cuando ninguna fuente responde a una pregunta, el agente le avisa a la persona.`,
      show`el fragmento y las palabras verde azuladas desaparecen, la página se encoge y va al centro, y la persona vuelve a la izquierda; un globo con la Tierra adentro sale del robot, pasa por encima de la página, donde ninguna línea se resalta, y sigue hasta la persona``80%`(
        moves.askThePerson,
      ),
      say`El agente no inventa una respuesta.`,
    ];
  },
});
