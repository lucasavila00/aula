import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "example-kit";

import numbersOnScreen from "./numbers-on-screen.ts";
import soundOfTheLanguage from "./sound-of-the-language.ts";

// Um vídeo de exemplo em português brasileiro (#1429): a raiz própria deste exemplo declara
// `"language": "pt-BR"` no seu `aula.json`, e narra com a voz aula-voice de pt-BR. O tema da
// raiz (`theme.ts`) dá os limites do método para o português; o tema do vídeo é o do kit, com
// a leitura de uma palavra técnica em inglês no léxico do projeto.
export default AulaVideo({
  id: "language-pt-br",
  music: false,
  title: say`Um vídeo em português brasileiro`,
  theme: m.mergeTheme(theme, {
    narration: { lexicon: { Docker: { say: "dóquer" } } },
  }),
  storyboard: `Um exemplo curto da narração em português brasileiro: a voz, os números, os valores em reais e os nomes de arquivos lidos como palavras. Dois capítulos, um minuto de voz.`,
  thumbnail: () => m.Text("Olá", { fontSize: 96 }),
  chapters: [soundOfTheLanguage, numbersOnScreen],
});
