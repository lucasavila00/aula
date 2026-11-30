import { m, defineChapter } from "@beff/lonim";

export default defineChapter({
  heading: "Misspelled",
  metaphor: "a sheet",
  body: (c) => {
    c.paragraph();
    c.say("Words.");
    // @ts-expect-error -- the misspelled method is the test
    m.Circle().shiftt([1, 0]);
  },
});
