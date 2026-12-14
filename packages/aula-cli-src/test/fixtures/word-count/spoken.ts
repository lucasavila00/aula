import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "spoken-words",
  heading: say`Spoken words`,
  metaphor: "a square",
  camera: "off",
  timeline: () => [
    paragraph({}, {}),
    // 25 written words. The narrator says "Node.js" as three words, "1,024" as four
    // ("one thousand twenty four") and "GPU" as one: 50 spoken words.
    say`Node.js reads 1,024 GPU rows. Node.js reads 1,024 GPU rows. Node.js reads 1,024 GPU rows. Node.js reads 1,024 GPU rows. Node.js reads 1,024 GPU rows.`,
    show`a square fades in``25%`((s) => {
      s.play(m.FadeIn(m.Square({ sideLength: 1 })));
    }),
  ],
});
