import { defineChapter, paragraph, say, show } from "@beff/lonim";

export default defineChapter({
  heading: "Show first",
  metaphor: "a sheet",
  rows: () => [
    paragraph(),
    show("the sheet appears", () => {}),
    say("A bank owns loans."),
  ],
});
