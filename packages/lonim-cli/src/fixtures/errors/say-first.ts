import { defineChapter, say } from "@beff/lonim";

export default defineChapter({
  heading: "Say first",
  metaphor: "a sheet",
  rows: () => [say("Words before the paragraph.")],
});
