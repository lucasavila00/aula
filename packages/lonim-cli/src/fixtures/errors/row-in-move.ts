import { defineChapter, paragraph, say, show } from "@beff/lonim";

export default defineChapter({
  heading: "Row in a move",
  metaphor: "a sheet",
  rows: () => [
    paragraph(),
    say("Words."),
    show("a hold", () => {
      say("More words.");
    }),
  ],
});
