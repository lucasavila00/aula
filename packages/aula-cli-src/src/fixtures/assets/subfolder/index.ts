// A chapter in a subfolder: its paths start at its own folder.
import { defineProject } from "@beff/aula";
import { theme } from "../../errors/theme.ts";
import one from "./chapters/one.ts";

export default defineProject({
  id: "subfolder",
  music: false,
  title: "A chapter in a subfolder",
  theme,
  chapters: [one],
});
