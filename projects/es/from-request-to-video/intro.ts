import { AulaIntro, pronounce, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { intro } from "example-kit/request-video";

const README = "../../README.md";
const METHOD = "../../packages/aula-method/METHOD.md";
const MOON = "notes/from-request-to-video/nasa-fases-de-la-luna.md";

export default AulaIntro({
  metaphor: "la laptop con el video de la Luna: en lo que se convierten las palabras de una persona.",
  ambientMotion: "drift",
  timeline: () => {
    const moves = intro();
    return [
      paragraph`una persona recibe un video a partir de palabras sencillas, sin código.`({
        sources: [README, METHOD, MOON],
      }),
      say`En esta pantalla, la Luna gira alrededor de la Tierra, con la mitad clara siempre hacia el ${pronounce("Sol", { ipa: "ˈsol" })}.`,
      show`una laptop aparece en el centro; en la pantalla, la Luna da más de media vuelta alrededor de la Tierra, con el lado claro siempre hacia el Sol``20%`(
        moves.theMoonGoesAround,
      ),
      say`Una persona lo pidió con palabras sencillas, sin escribir código.`,
      show`la laptop se encoge y va a la derecha; la persona aparece a la izquierda, y un globo con la Luna adentro sale de la persona``30%`(
        moves.aPersonAsked,
      ),
      say`Este video sigue esa petición, desde las palabras hasta la pantalla.`,
      show`la persona desaparece; el globo va al borde izquierdo y la laptop, al borde derecho, y una flecha crece desde el globo hasta la laptop``30%`(
        moves.fromTheWordsToTheScreen,
      ),
    ];
  },
});
