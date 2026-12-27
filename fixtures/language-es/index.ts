import { AulaVideo, say } from "@beff/aula";

// Un video de ejemplo en español latinoamericano: la raíz propia de este ejemplo declara
// `"language": "es"` en su `aula.json`, y narra con la voz aula-voice de es. El idioma de
// la raíz da los límites del método para el español. Los colores son los del kit, y su léxico es para la
// narración en inglés.
export default AulaVideo({
  id: "language-es",
  linkId: "z_j_8JoHCjU-Bz5yBK9muw",
  music: false,
  title: say`Un video en español latinoamericano`,
  storyboard: `Un ejemplo corto de la narración en español latinoamericano: la voz, los números, los montos y los nombres de archivos leídos como palabras. Dos capítulos, un minuto de voz.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./sound-of-the-language.ts"), () => import("./numbers-on-screen.ts")],
});
