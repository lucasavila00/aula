import { AulaSeries } from "@beff/aula";
import fromRequestToVideo from "./01-from-request-to-video/index.ts";

// The real videos of the public website in Latin American Spanish, in this order.
export default AulaSeries({
  id: "aula-videos",
  title: "Videos de aula",
  warningsAreErrors: true,
  videos: [fromRequestToVideo],
});
