import { defineScene, fail } from "@beff/lonim";

export default defineScene({ heading: "Unknown option", metaphor: "a sheet" }, (s) => {
  s.paragraph({ sources: ["recap"], mechanism: "m", labels: [] });
  s.say("Words.");
  fail("E-KIT-UNKNOWN-THING", 'thing: no "colr"', { got: "colr", allowed: ["color", "size"] });
});
