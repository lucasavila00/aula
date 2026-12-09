// A project whose title has three bad `pronounce` words (render.ts).
import { defineProject, pronounce, say } from "@beff/aula";
import { theme } from "./theme.ts";

export default defineProject({
  id: "video",
  music: false,
  title: say`The ${pronounce("lead pipes", { aula: { say: "led pipes" } })} of ${pronounce("GB", { aula: { phonemes: "ɡ/b" } })} ${pronounce("x", { aula: { say: "" } })}`,
  theme,
  chapters: [],
});
