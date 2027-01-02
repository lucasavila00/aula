// The Brazilian Portuguese prompts that a person copies for their agent.
import type { CatalogStrings } from "aula-ui/ui-catalog";

import type { ENGLISH_PROMPTS } from "./en-prompts.ts";

/** The step that lets the person hear the files of a command. */
const OPEN_SOUNDS =
  "Abra para mim o index.html dessa pasta: ele toca os sons. Se você não conseguir abrir uma página no meu computador, me dê os arquivos de som.";

/** What the person changes in a prompt about one video. */
const YOUR_VIDEO = "Troque “Meu vídeo” pelo nome do seu vídeo.";

export const PORTUGUESE_PROMPTS: CatalogStrings<typeof ENGLISH_PROMPTS> = {
  askYourAgent: "Pedir ao seu agente",
  askAgent: "Pedir ao agente",
  give: "Copie este texto e dê ao seu agente.",
  copy: "Copiar o prompt",
  canAskFor: "Você também pode pedir:",
  projectAt: "{project} (endereço: {address})",
  video: "o vídeo {video}",
  videoOfPlaylist: "o vídeo {video} da playlist {playlist}",
  videoAtCommit: "o vídeo {video} no commit {commit}",
  playlist: {
    more: "Mais sobre a playlist {name}",
    rename: {
      item: "Renomear",
      title: "Renomear uma playlist",
      example: "Troque “Novo nome” pelo nome que você quer.",
      text: "No projeto {project} do aula-cloud, renomeie a playlist {playlist} para “Novo nome”. Me mostre o rascunho.",
    },
    order: {
      item: "Mudar a ordem dos vídeos",
      title: "Mudar a ordem dos vídeos",
      example: "Troque pela ordem que você quer.",
      text: "No projeto {project} do aula-cloud, faça de {last} o primeiro vídeo da playlist {playlist}. Me mostre o rascunho.",
    },
    add: {
      item: "Adicionar um vídeo",
      title: "Adicionar um vídeo",
      example: "Troque “senhas fortes” pelo seu assunto.",
      text: "No projeto {project} do aula-cloud, adicione um vídeo sobre senhas fortes à playlist {playlist}. Me mostre o rascunho.",
    },
    remove: {
      item: "Remover a playlist",
      title: "Remover uma playlist",
      text: "No projeto {project} do aula-cloud, remova a playlist {playlist} e todos os seus vídeos. Me mostre o rascunho.",
    },
  },
  ofVideo: {
    more: "Mais sobre o vídeo {name}",
    rename: {
      item: "Renomear",
      title: "Renomear um vídeo",
      example: "Troque “Novo nome” pelo nome que você quer.",
      text: "No projeto {project} do aula-cloud, renomeie {it} para “Novo nome”. Me mostre o rascunho.",
    },
    change: {
      item: "Mudar algo no vídeo",
      title: "Mudar algo em um vídeo",
      example: "Troque “encurte o primeiro capítulo” pelo que você quer.",
      text: "No projeto {project} do aula-cloud, altere {it}: encurte o primeiro capítulo. Me mostre o rascunho.",
    },
    narrator: {
      item: "Trocar o narrador",
      title: "Trocar o narrador de um vídeo",
      example: "Troque “George” pela voz que você quer. Seu agente pode listar as vozes.",
      text: "No projeto {project} do aula-cloud, altere {it}: troque o narrador para “George”. Me mostre o rascunho.",
    },
    remove: {
      item: "Remover o vídeo",
      title: "Remover um vídeo",
      text: "No projeto {project} do aula-cloud, remova {it}. Me mostre o rascunho.",
    },
  },
  download: {
    button: "Baixar",
    item: "Baixar o vídeo",
    title: "Baixar o vídeo",
    onComputer: "No computador do agente",
    onCloud: "No aula-cloud",
    size: { name: "Tamanho", onComputer: "Até 4K", onCloud: "Até 1080p, 60 quadros por segundo" },
    needs: {
      name: "Precisa de",
      onComputer: "ffmpeg e o código do projeto. Para 4K, 7 GB de memória ou mais",
      onCloud: "Nada",
    },
    voices: { name: "Vozes", onComputer: "Todas as vozes do vídeo", onCloud: "Todas as vozes do vídeo" },
    options: [
      "Legendas gravadas: sempre na imagem, para redes sociais",
      "Sem legendas",
      "4K: só no computador do agente",
      "Um arquivo menor: 720p, ou 30 quadros por segundo",
      "Outra voz do vídeo",
    ],
    text: [
      "No projeto {project} do aula-cloud, exporte {it} como arquivo MP4. Escolha onde fazer o arquivo:",
      "1. Veja o seu computador: quanta memória ele tem, e se tem o ffmpeg.",
      "2. Com 7 GB de memória ou mais, e com ffmpeg: clone o projeto e execute aula export. Para uma voz do servidor, crie uma URL de narração com a ferramenta make_narration_url, e execute aula export com ela.",
      "3. Com menos memória, ou sem ffmpeg: use a ferramenta export do aula-cloud.",
      "4. Só o seu computador consegue fazer 4K, com --resolution 2160. Em ~/.config/aula/config.jsonc, defina limits.maxMemoryGigabytes como 8 ou mais, de acordo com a memória do seu computador: sem essa configuração, o aula usa 4. Se o seu computador não conseguir fazer 4K, me diga por quê, e me pergunte antes de fazer um arquivo menor.",
      "5. Me diga qual das duas formas você usou, e me dê o arquivo ou o link dele.",
    ].join("\n"),
  },
  sounds: {
    voices: {
      item: "Ouvir todas as vozes",
      title: "Ouvir todas as vozes",
      text: [
        "Quero ouvir todas as vozes do aula-cloud.",
        "1. Obtenha as vozes e os preços com a ferramenta voices do aula-cloud.",
        "2. Crie uma URL de narração da organização {org} com a ferramenta make_narration_url.",
        "3. Para cada idioma das vozes, fale uma frase nesse idioma: npx -y @beff/aula-cli@latest speak <out> --text <phrase> --speech-server <url>, com --narrator <voice> para cada voz do idioma. <out> é uma pasta nova para cada idioma.",
        `4. Faça isso para cada idioma. ${OPEN_SOUNDS}`,
        "5. Me diga o preço de um minuto de cada voz.",
      ].join("\n"),
    },
    choose: {
      item: "Escolher uma voz para um vídeo",
      title: "Escolher uma voz para um vídeo",
      example: YOUR_VIDEO,
      text: [
        "Na organização {org} do aula-cloud, me ajude a escolher a voz do vídeo “Meu vídeo”.",
        "1. Clone o projeto dele e leia o roteiro.",
        "2. Obtenha as vozes com a ferramenta voices do aula-cloud, e escolha as que combinam com o vídeo.",
        "3. Crie uma URL de narração com a ferramenta make_narration_url.",
        "4. Fale algumas frases do vídeo nessas vozes: aula speak <out> --video <id> <chapter>:<line> --speech-server <url>, com --narrator <voice> para cada voz. <out> é uma pasta nova fora do projeto.",
        `5. ${OPEN_SOUNDS}`,
        "6. Me diga qual voz você prefere e por quê, e o preço de cada uma.",
        "7. Quando eu escolher uma voz, coloque-a como narrador do vídeo em um rascunho, e me mostre o rascunho.",
      ].join("\n"),
    },
    narration: {
      item: "Ouvir a narração de um vídeo",
      title: "Ouvir a narração de um vídeo",
      example: YOUR_VIDEO,
      text: [
        "Na organização {org} do aula-cloud, quero ouvir cada frase do vídeo “Meu vídeo” separadamente.",
        "1. Clone o projeto dele. Para uma voz do servidor, crie uma URL de narração com a ferramenta make_narration_url.",
        "2. Fale as frases: aula speak <out> --video <id>, com --speech-server <url> para uma voz do servidor. <out> é uma pasta nova fora do projeto.",
        `3. ${OPEN_SOUNDS}`,
        "4. Eu digo quais palavras soam erradas. Dê a cada uma os seus sons exatos, como explica o reference/narration.md do método, e fale a frase de novo com <chapter>:<line>.",
        "5. Quando todas as palavras soarem certas, me mostre o rascunho.",
      ].join("\n"),
    },
    music: {
      item: "Escolher a música",
      title: "Escolher a música de um vídeo",
      example: YOUR_VIDEO,
      text: [
        "Na organização {org} do aula-cloud, me ajude a escolher a música do vídeo “Meu vídeo”.",
        "1. Clone o projeto dele e leia o roteiro. Leia para que serve cada faixa de música: aula music.",
        "2. Faça um arquivo de som de cada faixa: aula music <out> --seed <a seed do vídeo>. <out> é uma pasta nova fora do projeto.",
        `3. ${OPEN_SOUNDS}`,
        "4. Me diga qual faixa você prefere e por quê. Se eu quiser outra mixagem de uma faixa, faça algumas com outras seeds.",
        "5. Quando eu escolher uma, escreva a faixa e a seed dela no vídeo em um rascunho, e me mostre o rascunho.",
      ].join("\n"),
    },
  },
  issue: {
    title: "Pedir ao seu agente que resolva esta issue",
    text: [
      "No projeto do aula-cloud com o endereço {address}, faça o que a issue {id} pede.",
      "A issue é {text}, {where}.",
      "Faça a mudança em um rascunho. Depois, adicione a issue à lista do rascunho com a ferramenta fixes.",
      "Mantenha as issues que a lista já tem. Me mostre o rascunho.",
    ].join(" "),
    inVideo: "na frase {sentence}",
    gone: "na frase {sentence}, que o vídeo não tem mais",
  },
  comment: {
    title: "Pedir ao seu agente que resolva este comentário",
    text: [
      "No projeto do aula-cloud com o endereço {address}, faça o que pede o comentário {id} do rascunho {branch}.",
      "O comentário é {text}, {where}.",
      "Leia as respostas dele com a ferramenta comments. Corrija o rascunho e faça o push.",
      "Depois, feche o comentário com a ferramenta answer, com o commit que você enviou.",
      "Se não conseguir, responda ao comentário e me avise.",
    ].join(" "),
    onDraft: "no rascunho inteiro",
    onSentence: "na frase {sentence} do vídeo {video}",
    gone: "na frase {sentence} do vídeo {video}, que a revisão {revision} não diz mais",
    changed: "na frase {sentence} do vídeo {video}, que a revisão {revision} diz como {now}",
  },
  notReady: {
    draft: {
      title: "Pedir ao seu agente que corrija este rascunho",
      text: [
        "No projeto do aula-cloud com o endereço {address}, o build da revisão {number} do rascunho {branch} falhou.",
        "Leia os erros com a ferramenta draft. Corrija-os no rascunho e faça o push.",
        "Depois, me mostre o rascunho.",
      ].join(" "),
    },
    version: {
      title: "Pedir ao seu agente que corrija esta versão",
      text: [
        "No projeto do aula-cloud com o endereço {address}, o build da versão {number} falhou.",
        "Leia os erros com a ferramenta project. Corrija-os em um novo rascunho e faça o push.",
        "Depois, me mostre o rascunho.",
      ].join(" "),
    },
  },
  ofDownload: {
    title: "Pedir ao seu agente que veja este download",
    text: [
      "No projeto do aula-cloud com o endereço {address}, a execução {run} do download {id} falhou. Ela faz o arquivo MP4 do vídeo {video}.",
      "Leia os erros com a ferramenta errors, e me diga a causa.",
      "Se a causa for o vídeo, corrija-o em um rascunho e me mostre o rascunho. Se não for, faça o arquivo de novo com a ferramenta retry.",
    ].join(" "),
  },
  run: {
    title: "Pedir ao seu agente que corrija esta execução",
    failed: "No projeto do aula-cloud com o endereço {address}, a execução {run} falhou.",
    failedAt: "No projeto do aula-cloud com o endereço {address}, a execução {run} falhou em {step}.",
    text: "Corrija estes erros no rascunho dela, ou em um novo rascunho se ele já foi publicado, e faça o push. Depois, me mostre o rascunho.",
  },
};
