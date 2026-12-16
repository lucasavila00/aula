import { AulaVideo, say } from "@beff/aula";
import { theme } from "example-kit";
import aQuietArrival from "./a-quiet-arrival.ts";
import aSteadyPace from "./a-steady-pace.ts";
import aLateFinish from "./a-late-finish.ts";

export default AulaVideo({
  id: "a-late-video",
  music: false,
  title: say`A Late Video Arrives Slowly`,
  theme,
  storyboard: `A test fixture: a short narrated video with no music bed.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [aQuietArrival, aSteadyPace, aLateFinish],
});
