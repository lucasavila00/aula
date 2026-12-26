// A video whose font file is not a font.
import { AulaVideo, say } from "@beff/aula";
import notes from "./notes.ttf";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "bad-font",
  music: false,
  title: say`Bad font`,
  theme: { picture: { fonts: [{ family: "Notes", file: notes }] } },
  chapters: [],
});
