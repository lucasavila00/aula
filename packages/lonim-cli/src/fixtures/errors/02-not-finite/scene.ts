import { Circle, defineScene } from "@beff/lonim";

export default defineScene({ heading: "Not finite", metaphor: "a sheet" }, (s) => {
  s.paragraph({ sources: ["recap"], mechanism: "m", labels: [] });
  s.say("Words.");
  s.add(Circle({ radius: Number.NaN }));
});
