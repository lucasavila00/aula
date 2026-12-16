// A project with one chapter that does not load (unloaded.test.ts).
import { AulaVideo, m, say } from "@beff/aula";
import good from "./good.ts";
import broken from "./broken.ts";
import { theme } from "../errors/theme.ts";

export default AulaVideo({
  thumbnail: () => m.Circle(),
  id: "unloaded",
  music: false,
  title: say`Unloaded`,
  theme,
  chapters: [good, broken],
});
