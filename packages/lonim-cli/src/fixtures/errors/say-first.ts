import { defineChapter } from "@beff/lonim";

export default defineChapter({
  heading: "Say first",
  metaphor: "a sheet",
  body: (c) => {
    c.say("Words before the paragraph.");
  },
});
