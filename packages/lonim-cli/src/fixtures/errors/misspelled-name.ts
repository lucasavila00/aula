import { m, defineScene } from "@beff/lonim";

export default defineScene({ heading: "Misspelled name", metaphor: "a sheet" }, (s) => {
  s.paragraph({ sources: ["recap"], mechanism: "m", labels: [] });
  s.say("Words.");
  // @ts-expect-error -- the misspelled name is the test
  s.add(m.Circel()); // oxlint-disable-line import/namespace
});
