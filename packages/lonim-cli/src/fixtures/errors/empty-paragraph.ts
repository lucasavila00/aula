import { defineChapter } from "@beff/lonim";

export default defineChapter({
  heading: "Empty paragraph",
  metaphor: "a sheet",
  body: (c) => {
    c.paragraph();
    c.paragraph();
    c.say("Words.");
  },
});
