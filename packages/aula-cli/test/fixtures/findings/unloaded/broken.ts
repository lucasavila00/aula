import { AulaChapter, say } from "@beff/aula";

export default AulaChapter({
  id: "broken",
  heading: say`Broken`,
  metaphor: "a square",
  ambientMotion: "off",
  timeline: () => {
    // As a call of a function that m does not have: the chapter does not load.
    throw new TypeError("m.Nothing is not a function");
  },
});
