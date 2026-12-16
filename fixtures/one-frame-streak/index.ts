import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "example-kit";
import aCupShrinks from "./a-cup-shrinks.ts";

export default AulaVideo({
  id: "one-frame-streak",
  music: false,
  title: say`One Frame Streak`,
  theme,
  storyboard: `A test fixture of issue #338: a cup grows by a pure scale, then morphs into a cup of another shape.`,
  thumbnail: (theme) => m.Square({ sideLength: 3, color: theme.picture.ink }),
  chapters: [aCupShrinks],
});
