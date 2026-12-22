// Chapters whose timeline is wrong, one way each: aula runs no move of the video.
import { AulaVideo, say } from "@beff/aula";
import { theme } from "../shared/theme.ts";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "errors",
  music: false,
  title: say`Errors`,
  theme,
  chapters: [
    () => import("./say-first.ts"),
    () => import("./empty-paragraph.ts"),
    () => import("./show-first.ts"),
    () => import("./bad-heading.ts"),
    () => import("./picture-as-clip.ts"),
    () => import("./path-as-clip.ts"),
    () => import("./silent-paragraph.ts"),
  ],
});
