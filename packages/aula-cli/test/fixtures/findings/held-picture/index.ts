// A picture held over two spoken lines, with a rule that reports the facts of the clock.
import { AulaVideo, say } from "@beff/aula";
import { clock } from "../rules.ts";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "held-picture",
  music: false,
  title: say`Held picture`,
  theme: { rules: { "test-clock": clock } },
  chapters: [() => import("./held.ts")],
});
