// A project with one picture held over two spoken lines (held-picture.test.ts).
import { AulaVideo, say } from "@beff/aula";
import held from "./held.ts";
import { theme } from "../errors/theme.ts";

export default AulaVideo({
  id: "held-picture",
  music: false,
  title: say`Held picture`,
  theme,
  chapters: [held],
});
