import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "example-kit";
import aRequestBecomesAVideo from "./a-request-becomes-a-video.ts";
import sourcesComeFirst from "./sources-come-first.ts";
import wordsAndPicturesTogether from "./words-and-pictures-together.ts";
import codeDrawsEachNote from "./code-draws-each-note.ts";
import theVoiceIsTheClock from "./the-voice-is-the-clock.ts";
import watchThenAsk from "./watch-then-ask.ts";
import { chain } from "./objects.ts";

export default AulaVideo({
  id: "from-request-to-video",
  music: { seed: "from-request-to-video-pt-br" },
  title: say`Do pedido ao vídeo`,
  // As leituras das palavras em inglês deste vídeo: o item say, o item show, o storyboard e os comandos.
  theme: m.mergeTheme(theme, {
    narration: {
      lexicon: {
        say: { say: "sei" },
        says: { say: "seis" },
        storyboard: { say: "estoribórdi" },
        export: { say: "ekispórti" },
        preview: { say: "priviú" },
        TypeScript: { say: "taipiscrípt" },
      },
    },
  }),
  storyboard: `Como um pedido em palavras simples vira um vídeo narrado do aula, em linhas gerais: a pessoa, o agente, as quatro peças do método e suas verificações, a voz como relógio e o ato de assistir. Cada afirmação vem de um arquivo deste repositório; cada parágrafo nomeia seus arquivos em \`sources\`.

Objetos recorrentes:
- A pessoa: uma pequena figura branca (uma cabeça redonda sobre um corpo arredondado) à esquerda do quadro. O agente: um pequeno quadrado branco de cantos arredondados, com dois pontos como olhos. Um segundo agente (o revisor) é a mesma figura. Os dois agem: carregam, empurram e largam objetos.
- O pedido: uma linha curta de palavras em verde-azulado que vai da pessoa ao agente.
- A cadeia: quatro blocos arredondados em fileira, da esquerda para a direita, ligados por setas cinza, cada um com seu nome acima: Fontes (uma pilha de páginas cinza), Roteiro (linhas verde-azuladas), Storyboard (linhas verde-azuladas em quadros pequenos), Animação (um plugue âmbar). Um bloco só de contorno ainda falta; um bloco preenchido está feito.
- A verificação: uma barra cinza curta atravessando a seta depois de um bloco. Ela sobe quando o bloco passa. Um problema é um ponto vermelho com uma cruz escura que rola de volta para o bloco que ele rejeita.
- A pilha de fontes: páginas cinza; um fio cinza fino liga um parágrafo à sua página.
- A coluna da linha do tempo: um capítulo como uma pilha vertical de blocos, em ordem cronológica. Um parágrafo é uma barra cinza fina, um say é um bloco verde-azulado com linhas curtas de palavras, um show é um bloco âmbar com um encaixe à direita. Um plugue âmbar no encaixe é a sua animação; um encaixe vazio ainda não tem uma.
- O quadro de vídeo: um retângulo 16:9 com uma barra de reprodução cinza, dentro de uma janela azul de navegador.
- A linha de tempo: uma linha horizontal. Uma barra verde é áudio falado, uma marca branca curta é o início de uma palavra, uma barra âmbar sob a linha é um movimento.
- aula: uma caixa violeta, os comandos que leem a pasta.

Cores: verde-azulado é texto (o pedido, as palavras dos says e as notas), âmbar é código que roda (a animação), verde é áudio de narração, azul é o navegador, violeta é o aula, vermelho é um problema, branco é um ator (a pessoa, os agentes). Cinza é estrutura.

Os números falados são exatos: quatro peças, um décimo de segundo antes da primeira palavra, uma espera de um segundo.`,
  thumbnail: () => chain({ made: 4, named: true }).group,
  chapters: [
    aRequestBecomesAVideo,
    sourcesComeFirst,
    wordsAndPicturesTogether,
    codeDrawsEachNote,
    theVoiceIsTheClock,
    watchThenAsk,
  ],
});
