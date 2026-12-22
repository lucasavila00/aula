import { AulaChapter, paragraph, say, show } from "@beff/aula";

/** A say of 4 200 words: more than the narrator reads at one time (4 096 tokens). */
const words = Array.from({ length: 4200 }, () => "word").join(" ");
const long = Object.assign([words], { raw: [words] }) as TemplateStringsArray;

export default AulaChapter({
  id: "long",
  heading: say`Long`,
  metaphor: "a page",
  camera: "off",
  timeline: () => [
    paragraph({}, {}),
    say`A short paragraph.`,
    show`a hold``25%`(() => {}),
    paragraph({}, {}),
    say`It starts here,`,
    say(long),
    show`a hold``25%`(() => {}),
  ],
});
