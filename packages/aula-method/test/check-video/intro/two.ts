import { AulaChapter, paragraph, say } from "@beff/aula";

/** A paragraph with no move: the `paragraph-no-move` rule of the method warns on it. */
export default AulaChapter({
  id: "two",
  heading: say`Two`,
  metaphor: "a square.",
  camera: "push-in",
  timeline: () => [paragraph({}, {}), say`Another line that is said and shows nothing at all.`],
});
