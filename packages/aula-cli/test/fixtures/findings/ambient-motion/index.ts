// A project with one chapter for each ambient motion, and one chapter with no ambient motion

import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "ambient-motion",
  music: false,
  title: say`Ambient motions`,
  chapters: [
    () => import("./breathe.ts"),
    () => import("./drift.ts"),
    () => import("./off.ts"),
    () => import("./none.ts"),
  ],
});
