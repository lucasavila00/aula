import { AulaSeries } from "@beff/aula";
import fromRequestToVideo from "./01-from-request-to-video/index.ts";

// Os vídeos reais do site público, nesta ordem.
export default AulaSeries({
  id: "aula-videos-pt-br",
  title: "Vídeos do aula",
  description:
    "Como o aula faz um vídeo narrado a partir de um pedido: o processo, o módulo de capítulo e o motor em Rust.",
  warningsAreErrors: true,
  videos: [fromRequestToVideo],
});
