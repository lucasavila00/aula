import { AulaSeries } from "@beff/aula";
import fromRequestToVideo from "./01-from-request-to-video/index.ts";

// The real videos of the public website in Spanish, in this order.
export default AulaSeries({
  id: "aula-videos",
  title: "Videos de aula",
  description:
    "Cómo aula hace un video narrado a partir de un pedido: el proceso, el módulo de capítulo y el motor en Rust.",
  warningsAreErrors: true,
  videos: [fromRequestToVideo],
});
