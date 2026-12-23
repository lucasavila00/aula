import { AulaVideo, say } from "@beff/aula";
import { theme } from "../../examples/example-kit/index.ts";

export default AulaVideo({
  id: "m-gallery",
  music: false,
  title: say`The m Gallery`,
  theme,
  storyboard: `A test fixture: each chapter draws one area of m in one still. A test compares each still with its PNG in \`stills/\`, so a change to the drawing of m changes a pixel there.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [
    () => import("./graphs.ts"),
    () => import("./braces.ts"),
    () => import("./plots.ts"),
    () => import("./text.ts"),
    () => import("./fields.ts"),
  ],
});
