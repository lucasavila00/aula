import { AulaPlaylist } from "@beff/aula";
import fromRequestToVideo from "./from-request-to-video/index.ts";

// Os vídeos reais do site público, nesta ordem.
export default AulaPlaylist({
  id: "aula-videos-pt-br",
  title: "Vídeos do aula",
  description:
    "Como o aula faz um vídeo narrado a partir de um pedido: as fontes, o plano, os objetos, o roteiro e a animação.",
  videos: [fromRequestToVideo],
});
