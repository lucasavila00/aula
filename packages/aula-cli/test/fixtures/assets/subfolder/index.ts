// A chapter in a subfolder: its imports start at its own folder.
import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "../../errors/theme.ts";
import one from "./chapters/one.ts";

export default AulaVideo({
  thumbnail: () => m.Circle(),
  id: "subfolder",
  music: false,
  title: say`A chapter in a subfolder`,
  theme,
  chapters: [one],
});
