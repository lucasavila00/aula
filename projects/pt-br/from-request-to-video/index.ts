import { AulaVideo, say } from "@beff/aula";
import { theme } from "example-kit";

export default AulaVideo({
  id: "from-request-to-video",
  music: { seed: "from-request-to-video-pt-br" },
  title: say`Do pedido ao vídeo`,
  // As cores do kit. O léxico dele é para a narração em inglês.
  theme: { picture: theme.picture },
  storyboard: `Como um pedido com palavras simples vira um vídeo narrado: a pessoa, o agente, as cinco etapas com as suas verificações, a voz como relógio, e o momento de assistir. O espectador ouve falar do aula pela primeira vez. Cada afirmação sobre o aula vem de um arquivo deste repositório.

Um vídeo pequeno passa por todas as etapas: uma pessoa pede um vídeo sobre a Lua. Os fatos dele vêm de uma página da National Geographic Brasil (notes/from-request-to-video/national-geographic-fases-da-lua.md): a Lua orbita em torno da Terra, e o Sol sempre ilumina metade dela.

Os capítulos, cada um com a sua ideia e o seu objeto central:
1. Um pedido vira um vídeo: uma pessoa pede, um agente trabalha em cinco etapas, e a pessoa assiste. As cinco etapas em fileira.
2. As fontes vêm primeiro: um vídeo diz só o que as suas fontes dizem. A página.
3. Os objetos antes das palavras: o plano lista o que volta no vídeo, e o agente desenha isso e compara com a página. A Lua.
4. Palavras e imagens juntas: cada frase tem a sua nota, desenhada aqui como um esboço, e um segundo agente lê as duas. O storyboard.
5. O código desenha cada nota: o código transforma um esboço numa imagem que se move, e a imagem é conferida. O painel.
6. A voz é o relógio: uma imagem começa a se mover com as suas palavras. A voz.
7. Primeiro assistir, depois pedir: a pessoa pede uma mudança, e só uma parte é refeita. O laptop. O último parágrafo é a recapitulação.

Os objetos (example-kit/request-video os desenha, e o asset-examples.ts dele os mostra):
- A pessoa: uma pessoa que sorri.
- O agente: um robô com uma antena. O revisor é um segundo robô.
- A lupa: a verificação, e só ela. Passa por cima da coisa que um agente confere.
- A marca: um disco branco com um visto quando uma verificação passou, um disco vermelho com uma cruz num problema.
- O balão: o que uma pessoa ou um agente pergunta ou pede. A coisa de que ele fala está dentro dele.
- A página: uma fonte, com uma imagem da Lua meio iluminada e linhas de texto.
- O plano: uma prancheta com um esboço do Sol, da Terra e da Lua.
- O Sol, a Terra, a Lua: cada um como um esboço branco (ainda não feito) e nas suas cores (pronto). O Sol está à esquerda da Lua, então a metade esquerda da Lua é clara. Uma Lua com a metade direita clara é o erro que uma verificação encontra. O Sol também é laranja: a mudança que a pessoa pede no capítulo 7.
- O painel: uma imagem do vídeo da Lua, num quadro 16:9: um esboço (o que a nota descreve), ou pronta.
- O storyboard: um painel com o esboço e as suas palavras embaixo.
- As palavras: traços verde-azulados, ou uma frase real: A Lua gira em torno da Terra.
- O tempo: uma linha branca fina que corre sobre a voz da esquerda para a direita.
- O código: uma peça âmbar com o sinal </>.
- A voz: um alto-falante verde com uma fileira de barras verdes (som) ou, para cada frase, uma linha verde reta com duas pontas (o tempo que o aula prevê, sem som).
- O laptop: o vídeo como a pessoa o assiste.
- As cinco etapas: a página, o plano, as três coisas prontas, o storyboard e o painel pronto, ligados por setas cinza. Os seus nomes estão na tela: Fontes, Plano, Objetos, Roteiro, Animação.

Cores: branco é um ator, uma marca ou um esboço; verde-azulado são as palavras do roteiro; âmbar é código; verde é som; vermelho, sempre com uma cruz, é um problema; cinza é estrutura. O Sol, a Terra e a Lua têm as suas próprias cores.

O único número falado é exato: cinco etapas.`,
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
