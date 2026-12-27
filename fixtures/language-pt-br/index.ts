import { AulaVideo, say } from "@beff/aula";

// Um vídeo de exemplo em português brasileiro: a raiz própria deste exemplo declara
// `"language": "pt-BR"` no seu `aula.json`, e narra com a voz aula-voice de pt-BR. A língua da
// raiz dá os limites do método para o português. As cores são as do kit, e o léxico dele é para a
// narração em inglês.
export default AulaVideo({
  id: "language-pt-br",
  linkId: "BBgLZ59fyTmykR6d60QZzQ",
  music: false,
  title: say`Um vídeo em português brasileiro`,
  storyboard: `Um exemplo curto da narração em português brasileiro: a voz, os números, os valores em reais e os nomes de arquivos lidos como palavras. Dois capítulos, um minuto de voz.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./sound-of-the-language.ts"), () => import("./numbers-on-screen.ts")],
});
