import { defineChapter, paragraph, say, show } from "@beff/aula";

import { thing } from "./thing.ts";

export default defineChapter({
  heading: "Kit error",
  metaphor: "a sheet",
  hold: "off",
  rows: () => [
    paragraph(),
    say`Words.`,
    show`a thing``25%`((s) => {
      s.add(thing("colr"));
    }),
  ],
});
