// A project with one picture held over two spoken lines (held-picture.test.ts).
import { defineProject } from "@beff/aula";
import held from "./held.ts";
import { theme } from "../errors/theme.ts";

export default defineProject({
  id: "held-picture",
  music: false,
  title: "Held picture",
  theme,
  chapters: [held],
});
