import { m, defineChapter } from "@beff/lonim";

export default defineChapter({
  heading: "Updater throws",
  metaphor: "a sheet",
  body: (c) => {
    c.paragraph();
    c.say("Words.");
    const circle = m.Circle();
    circle.addUpdater(
      () => {
        throw new Error("the updater broke");
      },
      { callUpdater: true },
    );
    c.add(circle);
    c.wait(1);
  },
});
