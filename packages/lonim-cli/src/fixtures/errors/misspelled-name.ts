import { m, defineChapter } from "@beff/lonim";

export default defineChapter({
  heading: "Misspelled name",
  metaphor: "a sheet",
  body: (c) => {
    c.paragraph();
    c.say("Words.");
    // @ts-expect-error -- the misspelled name is the test
    c.add(m.Circel()); // oxlint-disable-line import/namespace
  },
});
