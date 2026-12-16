// A helper in another folder draws the file that its caller imports: an imported file passes
// across files.
import { AulaVideo, say } from "@beff/aula";
import { theme } from "../../errors/theme.ts";
import { framedPicture } from "./chapters.ts";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "across",
  music: false,
  title: say`Across files`,
  theme,
  chapters: [framedPicture],
});
