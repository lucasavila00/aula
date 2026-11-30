import { defineScene } from "@beff/lonim";

export default defineScene({ heading: "Empty paragraph", metaphor: "a sheet" }, (s) => {
  s.paragraph();
  s.paragraph();
  s.say("Words.");
});
