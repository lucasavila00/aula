import { AulaVideo, say } from "@beff/aula";

// A video that the series does not import: it is not part of it.
export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "unlisted",
  music: false,
  title: say`Unlisted`,
  chapters: [],
});
