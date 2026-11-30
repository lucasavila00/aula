import { m, defineScene } from "@beff/lonim";

export default defineScene({ heading: "Updater throws", metaphor: "a sheet" }, (s) => {
  s.paragraph({ sources: ["recap"], mechanism: "m", labels: [] });
  s.say("Words.");
  const c = m.Circle();
  c.addUpdater(
    () => {
      throw new Error("the updater broke");
    },
    { callUpdater: true },
  );
  s.add(c);
  s.wait(1);
});
