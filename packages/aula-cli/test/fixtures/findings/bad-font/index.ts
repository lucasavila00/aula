// A video whose font file is not a font.
import { AulaVideo, say } from "@beff/aula";
import { theme } from "../shared/theme.ts";
import notes from "./notes.ttf";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "bad-font",
  music: false,
  title: say`Bad font`,
  theme: { ...theme, picture: { ...theme.picture, fonts: [{ family: "Notes", file: notes }] } },
  chapters: [],
});
