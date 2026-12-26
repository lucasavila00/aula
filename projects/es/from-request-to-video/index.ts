import { AulaVideo, say } from "@beff/aula";
import { theme } from "example-kit";

export default AulaVideo({
  id: "from-request-to-video",
  music: { seed: "from-request-to-video-es-419" },
  title: say`De la petición al video`,
  // Los colores del kit. Su léxico es para la narración en inglés.
  theme: { picture: theme.picture },
  storyboard: `Cómo una petición con palabras sencillas se convierte en un video narrado: la persona, el agente, los cinco pasos con sus revisiones, la voz como reloj, y el momento de ver el video. El espectador oye hablar de aula por primera vez. Cada afirmación sobre aula viene de un archivo de este repositorio.

Un video pequeño pasa por todos los pasos: una persona pide un video sobre la Luna. Sus datos vienen de una página de la NASA en español (notes/from-request-to-video/nasa-fases-de-la-luna.md): la Luna gira alrededor de la Tierra, y el Sol siempre ilumina una mitad de ella.

Los capítulos, cada uno con su idea y su objeto central:
1. Una petición se convierte en un video: una persona pide, un agente trabaja en cinco pasos, y la persona ve el video. Los cinco pasos en fila.
2. Las fuentes van primero: un video dice solo lo que dicen sus fuentes. La página.
3. Los objetos antes que las palabras: el plan enumera lo que vuelve en el video, y el agente lo dibuja y lo compara con la página. La Luna.
4. Palabras e imágenes juntas: cada frase tiene su nota, dibujada aquí como un boceto, y un segundo agente lee las dos. El guion gráfico.
5. El código dibuja cada nota: el código convierte un boceto en una imagen que se mueve, y la imagen se revisa. El panel.
6. La voz es el reloj: una imagen empieza a moverse con sus palabras. La voz.
7. Primero ver, luego pedir: la persona pide un cambio, y solo una parte se hace otra vez. La laptop. El último párrafo es el repaso.

Los objetos (example-kit/request-video los dibuja, y su asset-examples.ts los muestra):
- La persona: una persona que sonríe.
- El agente: un robot con una antena. El revisor es un segundo robot.
- La lupa: la revisión, y solo eso. Pasa por encima de lo que un agente revisa.
- La marca: un disco blanco con una palomita cuando una revisión pasó, un disco rojo con una cruz en un problema.
- El globo: lo que una persona o un agente pregunta o pide. La cosa de la que habla está adentro.
- La página: una fuente, con una imagen de la Luna medio iluminada y líneas de texto.
- El plan: un portapapeles con un boceto del Sol, la Tierra y la Luna.
- El Sol, la Tierra, la Luna: cada uno como un boceto blanco (todavía sin hacer) y en sus colores (terminado). El Sol está a la izquierda de la Luna, así que la mitad izquierda de la Luna es clara. Una Luna con la mitad derecha clara es el error que encuentra una revisión. El Sol también es naranja: el cambio que la persona pide en el capítulo 7.
- El panel: una imagen del video de la Luna, en un cuadro 16:9: un boceto (lo que describe la nota), o terminada.
- El guion gráfico: un panel con el boceto y sus palabras debajo.
- Las palabras: trazos verde azulados, o una frase real: La Luna gira alrededor de la Tierra.
- El tiempo: una línea blanca fina que corre sobre la voz de izquierda a derecha.
- El código: una ficha ámbar con el signo </>.
- La voz: un altavoz verde con una fila de barras verdes (sonido) o, para cada frase, una línea verde plana con dos extremos (el tiempo que aula predice, sin sonido).
- La laptop: el video como lo ve la persona.
- Los cinco pasos: la página, el plan, las tres cosas terminadas, el guion gráfico y el panel terminado, unidos por flechas grises. Sus nombres están en la pantalla: Fuentes, Plan, Objetos, Guion, Animación.

Colores: el blanco es un actor, una marca o un boceto; el verde azulado es las palabras del guion; el ámbar es código; el verde es sonido; el rojo, siempre con una cruz, es un problema; el gris es estructura. El Sol, la Tierra y la Luna tienen sus propios colores.

El único número hablado es exacto: cinco pasos.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [
    () => import("./a-request-becomes-a-video.ts"),
    () => import("./sources-come-first.ts"),
    () => import("./objects-before-words.ts"),
    () => import("./words-and-pictures-together.ts"),
    () => import("./code-draws-each-note.ts"),
    () => import("./the-voice-is-the-clock.ts"),
    () => import("./watch-then-ask.ts"),
  ],
});
