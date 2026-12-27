import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  id: "counter",
  linkId: "wymbgkCqtHxWKZQDW6S1Pw",
  music: false,
  title: say`Counter`,
  storyboard: `A test fixture: numbers that count in place. A counter is one text that stays on screen while its value changes.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./a-number-counts.ts")],
});
