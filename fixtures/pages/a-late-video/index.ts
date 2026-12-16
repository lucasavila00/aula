import { AulaVideo, m, say } from "@beff/aula";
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
  thumbnail: (theme) => m.Arc({ radius: 2, angle: Math.PI, color: theme.picture.accent }),
  chapters: [aQuietArrival, aSteadyPace, aLateFinish],
});
