import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "example-kit";

import numbersOnScreen from "./numbers-on-screen.ts";
import soundOfTheLanguage from "./sound-of-the-language.ts";

// Un video de ejemplo en español latinoamericano (#1418): la raíz propia de este ejemplo declara
// `"language": "es"` en su `aula.json`, y narra con la voz aula-voice de es. El tema de
// la raíz (`theme.ts`) da los límites del método para el español; el tema del video es el del
// kit, con la lectura de una palabra técnica en inglés en el léxico del proyecto.
export default AulaVideo({
  id: "language-es",
  music: false,
  title: say`Un video en español latinoamericano`,
  theme: m.mergeTheme(theme, {
    narration: { lexicon: { Docker: { say: "dóquer" } } },
  }),
  storyboard: `Un ejemplo corto de la narración en español latinoamericano: la voz, los números, los montos y los nombres de archivos leídos como palabras. Dos capítulos, un minuto de voz.`,
  thumbnail: () => m.Text("Hola", { fontSize: 96 }),
  chapters: [soundOfTheLanguage, numbersOnScreen],
});
