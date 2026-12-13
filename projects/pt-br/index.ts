import { AulaSeries } from "@beff/aula";
import fromRequestToVideo from "./01-from-request-to-video/index.ts";

// Os vídeos reais do site público, nesta ordem.
export default AulaSeries({
  id: "aula-videos-pt-br",
  title: "Vídeos do aula",
  warningsAreErrors: true,
  videos: [fromRequestToVideo],
});
