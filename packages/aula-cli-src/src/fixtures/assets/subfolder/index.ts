// A chapter in a subfolder: its paths start at its own folder.
import { AulaVideo, say } from "@beff/aula";
import { theme } from "../../errors/theme.ts";
import one from "./chapters/one.ts";

export default AulaVideo({
  id: "subfolder",
  music: false,
  title: say`A chapter in a subfolder`,
  theme,
  chapters: [one],
});
