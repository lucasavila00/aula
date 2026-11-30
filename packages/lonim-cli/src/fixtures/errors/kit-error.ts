import { defineChapter } from "@beff/lonim";

import { thing } from "./thing.ts";

export default defineChapter({
  heading: "Kit error",
  metaphor: "a sheet",
  body: (c) => {
    c.paragraph();
    c.say("Words.");
    c.add(thing("colr"));
  },
});
