import { m, defineChapter, paragraph, pronounce, say, show } from "@beff/aula";

export default defineChapter({
  heading: say`How a Mobject is ${pronounce("read", { say: "red" })}`,
  metaphor: "a label that keeps its name.",
  camera: "push-in",
  rows: () => {
    const label = m.Text("Mobject", { fontSize: 48 });
    const box = m.SurroundingRectangle(label, { buff: 0.3 });
    return [
      paragraph(),
      say`In aula, a Mobject is a thing on the screen.`,
      show`the word Mobject writes in the centre``25%`((s) => {
        s.play(m.Write(label));
      }),
      say`Aula's narrator reads each Mobject in the same way, and GB is Great Britain.`,
      show`a box grows around the word``25%`((s) => {
        s.play(m.Create(box));
      }),
      paragraph(),
      say`Here the file is 4 ${pronounce("GB", { say: "gigabytes" })}: pronounce comes first.`,
      show`the box and the word fade out``25%`((s) => {
        s.play(m.FadeOut(label), m.FadeOut(box));
      }),
    ];
  },
});
