// A project of chapters that fail, one way each (runner.test.ts).
import { AulaVideo, say } from "@beff/aula";
import { theme } from "./theme.ts";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "errors",
  music: false,
  title: say`Errors`,
  theme,
  chapters: [
    () => import("./say-first.ts"),
    () => import("./not-finite.ts"),
    () => import("./updater-throws.ts"),
    () => import("./kit-error.ts"),
    () => import("./empty-paragraph.ts"),
    () => import("./bad-latex.ts"),
    () => import("./item-in-move.ts"),
    () => import("./show-first.ts"),
    () => import("./bad-heading.ts"),
  ],
});
