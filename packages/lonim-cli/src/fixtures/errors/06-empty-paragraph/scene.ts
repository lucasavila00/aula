import { defineScene } from "@beff/lonim";

export default defineScene({ heading: "Empty paragraph", metaphor: "a sheet" }, (s) => {
  s.paragraph({ sources: ["recap"], mechanism: "m", labels: [] });
  s.paragraph({ sources: ["recap"], mechanism: "m", labels: [] });
  s.say("Words.");
});
