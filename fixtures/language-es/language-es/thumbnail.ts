// Un video de ejemplo en español latinoamericano: la raíz propia de este ejemplo declara
// `"language": "es"` en su `aula.json`, y narra con la voz aula-voice de es. El idioma de
// la raíz da los límites del método para el español. Los colores son los del kit, y su léxico es para la
// narración en inglés.
// Un ejemplo corto de la narración en español latinoamericano: la voz, los números, los montos y los nombres de archivos leídos como palabras. Dos capítulos, un minuto de voz.
import { AulaThumbnail, m } from "@beff/aula";

export default AulaThumbnail(() => m.Text("Hola", { fontSize: 96 }));
