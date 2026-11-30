import { m, defineScene } from "@beff/lonim";

export default defineScene({ heading: "Misspelled", metaphor: "a sheet" }, (s) => {
  s.paragraph();
  s.say("Words.");
  // @ts-expect-error -- the misspelled method is the test
  m.Circle().shiftt([1, 0]);
});
