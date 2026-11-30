import { m, defineChapter, paragraph, say, show } from "@beff/lonim";

export default defineChapter({
  heading: "Unknown option",
  metaphor: "a sheet",
  rows: () => [
    paragraph(),
    say("Words."),
    show("a thing", () => {
      m.fail("E-KIT-UNKNOWN-THING", 'thing: no "colr"', { got: "colr", allowed: ["color", "size"] });
    }),
  ],
});
