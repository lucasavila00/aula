import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  music: false,
  title: say`Bad lexicon`,
  theme: { narration: { lexicon: { "two words": { say: "no" } } } },
  chapters: [],
});
