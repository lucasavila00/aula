import { AulaChapter, say } from "@beff/aula";

export default AulaChapter({
  id: "broken",
  heading: say`Broken`,
  metaphor: "a square",
  camera: "off",
  rows: () => {
    // As a call of a function that m does not have: the chapter does not load.
    throw new TypeError("m.Nothing is not a function");
  },
});
