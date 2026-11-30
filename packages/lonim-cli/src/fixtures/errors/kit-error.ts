import { defineChapter, paragraph, say, show } from "@beff/lonim";

import { thing } from "./thing.ts";

export default defineChapter({
  heading: "Kit error",
  metaphor: "a sheet",
  rows: () => [
    paragraph(),
    say("Words."),
    show("a thing", (s) => {
      s.add(thing("colr"));
    }),
  ],
});
