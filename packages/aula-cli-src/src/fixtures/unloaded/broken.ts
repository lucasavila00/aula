import { defineChapter } from "@beff/aula";

export default defineChapter({
  id: "broken",
  heading: "Broken",
  metaphor: "a square",
  camera: "off",
  rows: () => {
    // As a call of a function that m does not have: the chapter does not load.
    throw new TypeError("m.Nothing is not a function");
  },
});
