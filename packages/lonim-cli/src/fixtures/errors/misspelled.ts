import { m, defineChapter, paragraph, say, show } from "@beff/lonim";

export default defineChapter({
  heading: "Misspelled",
  metaphor: "a sheet",
  rows: () => [
    paragraph(),
    say("Words."),
    show("a circle", () => {
      // @ts-expect-error -- the misspelled method is the test
      m.Circle().shiftt([1, 0]);
    }),
  ],
});
