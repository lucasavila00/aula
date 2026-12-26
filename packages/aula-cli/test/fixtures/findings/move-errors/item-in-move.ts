import { AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "item-in-a-move",
  heading: say`Item in a move`,
  metaphor: "a sheet",
  ambientMotion: "off",
  timeline: () => [
    paragraph({}, {}),
    say`Words.`,
    show`a hold``25%`(() => {
      // oxlint-disable-next-line no-unused-expressions -- the error of this fixture: an item in a move
      say`More words.`;
    }),
  ],
});
