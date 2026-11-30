import { defineChapter, paragraph, say } from "@beff/lonim";

export default defineChapter({
  heading: "Empty paragraph",
  metaphor: "a sheet",
  rows: () => [paragraph(), paragraph(), say("Words.")],
});
