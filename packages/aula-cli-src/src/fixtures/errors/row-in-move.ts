import { defineChapter, paragraph, say, show } from "@beff/aula";

export default defineChapter({
  id: "row-in-a-move",
  heading: "Row in a move",
  metaphor: "a sheet",
  camera: "off",
  rows: () => [
    paragraph(),
    say`Words.`,
    show`a hold``25%`(() => {
      // oxlint-disable-next-line no-unused-expressions -- the error of this fixture: a row in a move
      say`More words.`;
    }),
  ],
});
