import { defineChapter } from "@beff/aula";

export default defineChapter({
  heading: "Broken",
  metaphor: "a square",
  hold: "off",
  rows: () => {
    // As a call of a function that m does not have: the chapter does not load.
    throw new TypeError("m.Nothing is not a function");
  },
});
