import { AulaChapter, m, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "sound-of-the-language",
  heading: say`O som da língua`,
  metaphor: "a voz que lê cada palavra na sua língua.",
  ambientMotion: "breathe",
  timeline: () => {
    const voice = m.Text("a voz", { fontSize: 48 }).moveTo([-1.8, 0.8]);
    const tempo = m.Text("50 ms", { fontSize: 48 }).moveTo([1.8, 0.8]);
    const year = m.Text("2024", { fontSize: 48 }).moveTo([-1.8, -0.8]);
    const road = m.Text("o caminho", { fontSize: 48 }).moveTo([1.8, -0.8]);

    return [
      paragraph(),
      say`A narração lê cada palavra com a voz da sua língua.`,
      show`as palavras a voz aparecem``25%`((s) => {
        s.play(m.FadeIn(voice));
      }),
      say`Por que o backend demora 50 ms para responder?`,
      show`o rótulo 50 ms aparece ao lado``25%`((s) => {
        s.play(m.FadeIn(tempo));
      }),

      paragraph(),
      say`Em maio de 2024, o coração da manhã guarda cada arquivo com carinho.`,
      show`o rótulo 2024 aparece embaixo``25%`((s) => {
        s.play(m.FadeIn(year));
      }),
      say`O filho caminha pela terra e sonha com o ferro do carro.`,
      show`o rótulo o caminho aparece ao lado``25%`((s) => {
        s.play(m.FadeIn(road));
      }),
    ];
  },
});
