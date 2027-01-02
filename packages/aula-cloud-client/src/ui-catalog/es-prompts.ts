// The Spanish prompts that a person copies for their agent.
import type { CatalogStrings } from "aula-ui/ui-catalog";

import type { ENGLISH_PROMPTS } from "./en-prompts.ts";

/** The step that lets the person hear the files of a command. */
const OPEN_SOUNDS =
  "Ábreme el index.html de esa carpeta: reproduce los sonidos. Si no puedes abrir una página en mi computadora, dame los archivos de sonido.";

/** What the person changes in a prompt about one video. */
const YOUR_VIDEO = "Cambia “Mi video” por el nombre de tu video.";

export const SPANISH_PROMPTS: CatalogStrings<typeof ENGLISH_PROMPTS> = {
  askYourAgent: "Pedir a tu agente",
  askAgent: "Pedir al agente",
  give: "Copia este texto y dáselo a tu agente.",
  copy: "Copiar el prompt",
  canAskFor: "También puedes pedir:",
  projectAt: "{project} (dirección: {address})",
  video: "el video {video}",
  videoOfPlaylist: "el video {video} de la lista {playlist}",
  videoAtCommit: "el video {video} en el commit {commit}",
  playlist: {
    more: "Más sobre la lista {name}",
    rename: {
      item: "Renombrar",
      title: "Renombrar una lista",
      example: "Cambia “Nuevo nombre” por el nombre que quieres.",
      text: "En el proyecto {project} de aula-cloud, renombra la lista {playlist} como “Nuevo nombre”. Muéstrame el borrador.",
    },
    order: {
      item: "Cambiar el orden de los videos",
      title: "Cambiar el orden de los videos",
      example: "Cámbialo por el orden que quieres.",
      text: "En el proyecto {project} de aula-cloud, haz que {last} sea el primer video de la lista {playlist}. Muéstrame el borrador.",
    },
    add: {
      item: "Agregar un video",
      title: "Agregar un video",
      example: "Cambia “contraseñas seguras” por tu tema.",
      text: "En el proyecto {project} de aula-cloud, agrega un video sobre contraseñas seguras a la lista {playlist}. Muéstrame el borrador.",
    },
    remove: {
      item: "Quitar la lista",
      title: "Quitar una lista",
      text: "En el proyecto {project} de aula-cloud, quita la lista {playlist} y todos sus videos. Muéstrame el borrador.",
    },
  },
  ofVideo: {
    more: "Más sobre el video {name}",
    rename: {
      item: "Renombrar",
      title: "Renombrar un video",
      example: "Cambia “Nuevo nombre” por el nombre que quieres.",
      text: "En el proyecto {project} de aula-cloud, renombra {it} como “Nuevo nombre”. Muéstrame el borrador.",
    },
    change: {
      item: "Cambiar algo en el video",
      title: "Cambiar algo en un video",
      example: "Cambia “acorta su primer capítulo” por lo que quieres.",
      text: "En el proyecto {project} de aula-cloud, modifica {it}: acorta su primer capítulo. Muéstrame el borrador.",
    },
    narrator: {
      item: "Cambiar el narrador",
      title: "Cambiar el narrador de un video",
      example: "Cambia “George” por la voz que quieres. Tu agente puede listar las voces.",
      text: "En el proyecto {project} de aula-cloud, modifica {it}: cambia el narrador a “George”. Muéstrame el borrador.",
    },
    remove: {
      item: "Quitar el video",
      title: "Quitar un video",
      text: "En el proyecto {project} de aula-cloud, quita {it}. Muéstrame el borrador.",
    },
  },
  download: {
    button: "Descargar",
    item: "Descargar el video",
    title: "Descargar el video",
    onComputer: "En la computadora del agente",
    onCloud: "En aula-cloud",
    size: { name: "Tamaño", onComputer: "Hasta 4K", onCloud: "Hasta 1080p, 60 cuadros por segundo" },
    needs: {
      name: "Necesita",
      onComputer: "ffmpeg y el código del proyecto. Para 4K, 7 GB de memoria o más",
      onCloud: "Nada",
    },
    voices: { name: "Voces", onComputer: "Todas las voces del video", onCloud: "Todas las voces del video" },
    options: [
      "Subtítulos grabados: siempre en la imagen, para redes sociales",
      "Sin subtítulos",
      "4K: solo en la computadora del agente",
      "Un archivo más pequeño: 720p, o 30 cuadros por segundo",
      "Otra voz del video",
    ],
    text: [
      "En el proyecto {project} de aula-cloud, exporta {it} como archivo MP4. Elige dónde crear el archivo:",
      "1. Mira tu computadora: cuánta memoria tiene, y si tiene ffmpeg.",
      "2. Con 7 GB de memoria o más, y con ffmpeg: clona el proyecto y ejecuta aula export. Para una voz del servidor, crea una URL de narración con la herramienta make_narration_url, y ejecuta aula export con ella.",
      "3. Con menos memoria, o sin ffmpeg: usa la herramienta export de aula-cloud.",
      "4. Solo tu computadora puede crear 4K, con --resolution 2160. En ~/.config/aula/config.jsonc, define limits.maxMemoryGigabytes como 7 o más, según la memoria de tu computadora: sin esa configuración, aula usa 4. Si tu computadora no puede crear 4K, dime por qué, y pregúntame antes de crear un archivo más pequeño.",
      "5. Dime cuál de las dos formas usaste, y dame el archivo o su enlace.",
    ].join("\n"),
  },
  sounds: {
    voices: {
      item: "Escuchar todas las voces",
      title: "Escuchar todas las voces",
      text: [
        "Quiero escuchar todas las voces de aula-cloud.",
        "1. Obtén las voces y sus precios con la herramienta voices de aula-cloud.",
        "2. Crea una URL de narración de la organización {org} con la herramienta make_narration_url.",
        "3. Para cada idioma de las voces, di una frase en ese idioma: npx -y @beff/aula-cli@latest speak <out> --text <phrase> --speech-server <url>, con --narrator <voice> para cada voz del idioma. <out> es una carpeta nueva para cada idioma.",
        `4. Haz esto para cada idioma. ${OPEN_SOUNDS}`,
        "5. Dime el precio de un minuto de cada voz.",
      ].join("\n"),
    },
    choose: {
      item: "Elegir una voz para un video",
      title: "Elegir una voz para un video",
      example: YOUR_VIDEO,
      text: [
        "En la organización {org} de aula-cloud, ayúdame a elegir la voz del video “Mi video”.",
        "1. Clona su proyecto y lee su guion.",
        "2. Obtén las voces con la herramienta voices de aula-cloud, y elige las que combinan con el video.",
        "3. Crea una URL de narración con la herramienta make_narration_url.",
        "4. Di algunas frases del video con esas voces: aula speak <out> --video <id> <chapter>:<line> --speech-server <url>, con --narrator <voice> para cada voz. <out> es una carpeta nueva fuera del proyecto.",
        `5. ${OPEN_SOUNDS}`,
        "6. Dime qué voz prefieres y por qué, y el precio de cada una.",
        "7. Cuando yo elija una voz, ponla como narrador del video en un borrador, y muéstrame el borrador.",
      ].join("\n"),
    },
    narration: {
      item: "Escuchar la narración de un video",
      title: "Escuchar la narración de un video",
      example: YOUR_VIDEO,
      text: [
        "En la organización {org} de aula-cloud, quiero escuchar cada frase del video “Mi video” por separado.",
        "1. Clona su proyecto. Para una voz del servidor, crea una URL de narración con la herramienta make_narration_url.",
        "2. Di las frases: aula speak <out> --video <id>, con --speech-server <url> para una voz del servidor. <out> es una carpeta nueva fuera del proyecto.",
        `3. ${OPEN_SOUNDS}`,
        "4. Yo te digo qué palabras suenan mal. Dale a cada una sus sonidos exactos, como explica reference/narration.md del método, y di su frase otra vez con <chapter>:<line>.",
        "5. Cuando todas las palabras suenen bien, muéstrame el borrador.",
      ].join("\n"),
    },
    music: {
      item: "Elegir la música",
      title: "Elegir la música de un video",
      example: YOUR_VIDEO,
      text: [
        "En la organización {org} de aula-cloud, ayúdame a elegir la música del video “Mi video”.",
        "1. Clona su proyecto y lee su guion. Lee para qué sirve cada pista de música: aula music.",
        "2. Crea un archivo de sonido de cada pista: aula music <out> --seed <la semilla del video>. <out> es una carpeta nueva fuera del proyecto.",
        `3. ${OPEN_SOUNDS}`,
        "4. Dime qué pista prefieres y por qué. Si quiero otra mezcla de una pista, crea algunas con otras semillas.",
        "5. Cuando yo elija una, escribe su pista y su semilla en el video en un borrador, y muéstrame el borrador.",
      ].join("\n"),
    },
  },
  issue: {
    title: "Pedir a tu agente que resuelva esta incidencia",
    text: [
      "En el proyecto de aula-cloud con la dirección {address}, haz lo que pide la incidencia {id}.",
      "La incidencia es {text}, {where}.",
      "Haz el cambio en un borrador. Después, agrega la incidencia a la lista del borrador con la herramienta fixes.",
      "Conserva las incidencias que la lista ya tiene. Muéstrame el borrador.",
    ].join(" "),
    inVideo: "en la frase {sentence}",
    gone: "en la frase {sentence}, que el video ya no tiene",
  },
  comment: {
    title: "Pedir a tu agente que resuelva este comentario",
    text: [
      "En el proyecto de aula-cloud con la dirección {address}, haz lo que pide el comentario {id} del borrador {branch}.",
      "El comentario es {text}, {where}.",
      "Lee sus respuestas con la herramienta comments. Corrige el borrador y haz push.",
      "Después, cierra el comentario con la herramienta answer, con el commit que enviaste.",
      "Si no puedes hacerlo, responde al comentario y avísame.",
    ].join(" "),
    onDraft: "en todo el borrador",
    onSentence: "en la frase {sentence} del video {video}",
    gone: "en la frase {sentence} del video {video}, que la revisión {revision} ya no dice",
    changed: "en la frase {sentence} del video {video}, que la revisión {revision} dice como {now}",
  },
  notReady: {
    draft: {
      title: "Pedir a tu agente que corrija este borrador",
      text: [
        "En el proyecto de aula-cloud con la dirección {address}, el build de la revisión {number} del borrador {branch} falló.",
        "Lee sus errores con la herramienta draft. Corrígelos en el borrador y haz push.",
        "Después, muéstrame el borrador.",
      ].join(" "),
    },
    version: {
      title: "Pedir a tu agente que corrija esta versión",
      text: [
        "En el proyecto de aula-cloud con la dirección {address}, el build de la versión {number} falló.",
        "Lee sus errores con la herramienta project. Corrígelos en un nuevo borrador y haz push.",
        "Después, muéstrame el borrador.",
      ].join(" "),
    },
  },
  ofDownload: {
    title: "Pedir a tu agente que revise esta descarga",
    text: [
      "En el proyecto de aula-cloud con la dirección {address}, la ejecución {run} de la descarga {id} falló. Crea el archivo MP4 del video {video}.",
      "Lee sus errores con la herramienta errors, y dime la causa.",
      "Si la causa es el video, corrígelo en un borrador y muéstrame el borrador. Si no, crea el archivo otra vez con la herramienta retry.",
    ].join(" "),
  },
  run: {
    title: "Pedir a tu agente que corrija esta ejecución",
    failed: "En el proyecto de aula-cloud con la dirección {address}, la ejecución {run} falló.",
    failedAt: "En el proyecto de aula-cloud con la dirección {address}, la ejecución {run} falló en {step}.",
    text: "Corrige estos errores en su borrador, o en un nuevo borrador si ya está publicado, y haz push. Después, muéstrame el borrador.",
  },
};
