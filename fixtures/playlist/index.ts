import { AulaPlaylist } from "@beff/aula";
import startHere from "./start-here/index.ts";
import nextSteps from "./next-steps/index.ts";

// A playlist of fixtures/index.ts, and a repository of its own. The order is the order of `videos`.
export default AulaPlaylist({
  id: "playlist",
  title: "Playlist",
  description: "A playlist of two videos.",
  videos: [startHere, nextSteps],
});
