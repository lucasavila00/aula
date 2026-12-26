import { AulaPlaylist } from "@beff/aula";
import fromRequestToVideo from "./from-request-to-video/index.ts";

// The real videos of the public website in Spanish, in this order.
export default AulaPlaylist({
  id: "aula-videos",
  title: "Videos de aula",
  description:
    "Cómo aula hace un video narrado a partir de una petición: el proceso, el módulo de capítulo y el motor en Rust.",
  videos: [fromRequestToVideo],
});
