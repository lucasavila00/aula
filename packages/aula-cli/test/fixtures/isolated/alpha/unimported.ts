// A half-written chapter: its module throws when it loads.
import { AulaChapter, say } from "@beff/aula";

const unfinished = (): never => {
  throw new Error("this chapter is half-written");
};

export default AulaChapter({
  id: unfinished(),
  heading: say`Unimported`,
  metaphor: "none",
  camera: "off",
  timeline: () => [],
});
