import { m, defineChapter } from "@beff/lonim";

export default defineChapter({
  heading: "Not finite",
  metaphor: "a sheet",
  body: (c) => {
    c.paragraph();
    c.say("Words.");
    c.add(m.Circle({ radius: Number.NaN }));
  },
});
