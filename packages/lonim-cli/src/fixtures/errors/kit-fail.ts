import { m, defineChapter } from "@beff/lonim";

export default defineChapter({
  heading: "Unknown option",
  metaphor: "a sheet",
  body: (c) => {
    c.paragraph();
    c.say("Words.");
    m.fail("E-KIT-UNKNOWN-THING", 'thing: no "colr"', { got: "colr", allowed: ["color", "size"] });
  },
});
