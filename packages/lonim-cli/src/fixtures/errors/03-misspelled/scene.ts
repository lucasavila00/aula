import { Circle, defineScene } from "@beff/lonim";

export default defineScene({ heading: "Misspelled", metaphor: "a sheet" }, (s) => {
  s.paragraph({ sources: ["recap"], mechanism: "m", labels: [] });
  s.say("Words.");
  // @ts-expect-error -- the misspelled method is the test
  Circle().shiftt([1, 0]);
});
