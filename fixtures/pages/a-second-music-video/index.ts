import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "example-kit";
import aWorkshopBegins from "./a-workshop-begins.ts";
import toolsOnTheBench from "./tools-on-the-bench.ts";
import framesAndJoints from "./frames-and-joints.ts";
import theFinishedWork from "./the-finished-work.ts";

export default AulaVideo({
  id: "a-second-music-video",
  music: { seed: "a-second-music-video" },
  title: say`A Second Music Video`,
  theme,
  storyboard: `A test fixture: a second narrated video with a music bed and four chapters.`,
  thumbnail: (theme) => m.Star(5, { outerRadius: 2, color: theme.picture.accent }),
  chapters: [aWorkshopBegins, toolsOnTheBench, framesAndJoints, theFinishedWork],
});
