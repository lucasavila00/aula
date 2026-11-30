import { m, defineChapter, paragraph, say, show } from "@beff/lonim";

export default defineChapter({
  heading: "Updater throws",
  metaphor: "a sheet",
  rows: () => [
    paragraph(),
    say("Words."),
    show("a circle", (s) => {
      const circle = m.Circle();
      circle.addUpdater(
        () => {
          throw new Error("the updater broke");
        },
        { callUpdater: true },
      );
      s.add(circle);
      s.wait(1);
    }),
  ],
});
