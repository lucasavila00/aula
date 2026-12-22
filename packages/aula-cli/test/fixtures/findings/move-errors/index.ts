// Chapters with a wrong move, one way each.
import { AulaVideo, say } from "@beff/aula";
import { theme } from "../shared/theme.ts";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "move-errors",
  music: false,
  title: say`Errors of moves`,
  theme,
  chapters: [
    () => import("./not-finite.ts"),
    () => import("./updater-throws.ts"),
    () => import("./kit-error.ts"),
    () => import("./bad-latex.ts"),
    () => import("./item-in-move.ts"),
    () => import("./not-a-file.ts"),
    () => import("./not-a-picture.ts"),
    () => import("./broken-picture.ts"),
    () => import("./gone-picture.ts"),
  ],
});
