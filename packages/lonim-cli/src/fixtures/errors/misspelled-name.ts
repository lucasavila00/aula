import { m, defineChapter, paragraph, say, show } from "@beff/lonim";

export default defineChapter({
  heading: "Misspelled name",
  metaphor: "a sheet",
  rows: () => [
    paragraph(),
    say("Words."),
    show("a circle", (s) => {
      // @ts-expect-error -- the misspelled name is the test
      s.add(m.Circel()); // oxlint-disable-line import/namespace
    }),
  ],
});
