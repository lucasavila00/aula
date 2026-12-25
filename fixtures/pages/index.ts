import { AulaPlaylist } from "@beff/aula";
import aLongMusicVideo from "./a-long-music-video/index.ts";
import aSecondMusicVideo from "./a-second-music-video/index.ts";
import aLateVideo from "./a-late-video/index.ts";

// The fixture site of the pages tests (packages/web-tests): three fixed videos, the first two
// with a music bed. The order is the order of `videos`.
export default AulaPlaylist({
  id: "pages",
  title: "Pages fixtures",
  videos: [aLongMusicVideo, aSecondMusicVideo, aLateVideo],
});
