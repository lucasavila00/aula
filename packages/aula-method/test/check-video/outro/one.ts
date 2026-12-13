import { AulaChapter, paragraph, say } from "@beff/aula";

/** A paragraph with no move: the `paragraph-no-move` rule of the method warns on it. */
export default AulaChapter({
  id: "one",
  heading: say`One`,
  metaphor: "a square.",
  camera: "push-in",
  timeline: () => [paragraph({}, {}), say`A line that is said and shows nothing at all.`],
});
